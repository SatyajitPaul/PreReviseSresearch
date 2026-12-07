#!/usr/bin/env python3
"""Offline empirical training & calibration pipeline for PreReviseResearch's
Universal Academic Hybrid AI Detector (v2).

Trains a calibrated L2-regularized Logistic Regression over:
  - Branch A: Sparse sublinear TF-IDF word 1-3-grams and character 3-5-grams
              (using the EXACT joint L2 norm `sqrt(16.0 + sum(tfidf^2))` of
              `src-tauri/src/ai_detector/mod.rs`)
  - Branch B: Standardized, [-3, 3]-clamped 16-dim stylometric feature vector
              across 8 writing-style families (exact Rust parity)

Supports BOTH:
  - scikit-learn + NumPy/SciPy (`--backend sklearn` or `--backend auto`)
  - Built-in pure-Python sparse L-BFGS L2-regularized Logistic Regression
    (`--backend pure` or automatic fallback when scikit-learn is unavailable)

Exports compact JSON (`< 400 KB`, version `"hybrid-tfidf-stylometry-lr-v2-universal"`)
matching `HybridModel` in `src-tauri/src/ai_detector/mod.rs`.

Usage:
  python scripts/ai_detector/train_model.py \
      --dataset /tmp/prerevise_universal_academic_corpus.jsonl \
      --out src-tauri/src/ai_detector/model.json
"""

from __future__ import annotations

import argparse
import json
import math
import random
import re
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

# Optional scikit-learn acceleration (graceful pure-Python fallback if absent)
try:
    import numpy as np  # type: ignore
    from scipy.sparse import csr_matrix, hstack  # type: ignore
    from sklearn.linear_model import LogisticRegression as SklearnLR  # type: ignore

    HAS_SKLEARN = True
except Exception:
    HAS_SKLEARN = False


MODEL_VERSION = "hybrid-tfidf-stylometry-lr-v2-universal"
DEFAULT_DRIFT_WEIGHT = 0.65
NORM_SMOOTH_SQ = 16.0
MAX_Z_CLAMP = 3.0

FUNCTION_WORDS = frozenset({
    "the", "of", "and", "to", "in", "a", "is", "that", "for", "it", "as", "was", "with", "on",
    "by", "be", "are", "this", "from", "or", "an", "at", "which", "but", "not", "we", "can",
    "has", "have", "were", "their", "also", "these", "more", "such", "may", "however", "thus",
    "therefore", "moreover", "furthermore", "additionally", "consequently", "nonetheless",
    "notably", "while", "although", "whereas", "between", "through", "into", "over", "under",
    "within", "across", "both", "each", "other", "than", "only",
})
AI_DISCOURSE = frozenset({
    "furthermore", "moreover", "additionally", "consequently", "nonetheless",
    "notably", "overall", "ultimately", "crucially", "importantly", "significantly", "essentially",
})
STYLE_NAMES = [
    "sent_cv", "sent_tail_ratio", "sent_sweet_spot", "mattr_50", "hapax_ratio", "guiraud_r",
    "ai_discourse_rate", "func_word_entropy", "trigram_repeat_rate", "opener_repeat_rate",
    "triad_density", "para_len_cv", "para_sent_consistency", "punct_ai_ratio",
    "word_bigram_entropy", "char_trigram_entropy",
]
ABBREVS = ("e.g.", "i.e.", "al.", "fig.", "eq.", "sec.", "vs.", "dr.", "prof.")
TRIAD_RE = re.compile(r"\b[a-z]{3,},\s+[a-z]{3,},?\s+and\s+[a-z]{3,}\b", re.I)
NON_WORD_SPLIT_RE = re.compile(r"[^\w'-]+", re.UNICODE)


# ---------------------------------------------------------------------------
# Exact Rust-Parity Tokenization, Sentence Splitting & 16-Dim Stylometry
# ---------------------------------------------------------------------------

def tokenize_words(text: str) -> list[str]:
    """Exact match to `tokenize_words` in `src-tauri/src/ai_detector/mod.rs`."""
    out: list[str] = []
    cur: list[str] = []
    for ch in text:
        if ch.isalnum() or ch in ("'", "-"):
            cur.append(ch)
        elif cur:
            tok = "".join(cur).strip("'-").lower()
            cur.clear()
            if tok and any(c.isalpha() for c in tok):
                out.append(tok)
    if cur:
        tok = "".join(cur).strip("'-").lower()
        if tok and any(c.isalpha() for c in tok):
            out.append(tok)
    return out


def split_sentences(text: str) -> list[str]:
    """Exact match to `split_sentences` in `src-tauri/src/ai_detector/mod.rs`."""
    out: list[str] = []
    cur: list[str] = []
    n = len(text)
    for i, ch in enumerate(text):
        cur.append(ch)
        if ch in (".", "!", "?"):
            next_ok = (i + 1 >= n) or text[i + 1].isspace()
            if next_ok:
                trimmed = "".join(cur).strip()
                low = trimmed.lower()
                is_abbrev = any(low.endswith(a) for a in ABBREVS)
                if not is_abbrev and len(tokenize_words(trimmed)) >= 3:
                    out.append(trimmed)
                    cur.clear()
    rem = "".join(cur).strip()
    if len(tokenize_words(rem)) >= 3:
        out.append(rem)
    return out


def mean_std(xs: list[float]) -> tuple[float, float]:
    if not xs:
        return 0.0, 0.0
    m = sum(xs) / len(xs)
    var = sum((x - m) ** 2 for x in xs) / len(xs)
    return m, math.sqrt(var)


def shannon_entropy_norm(counts: Counter[Any], total: int) -> float:
    if total <= 1 or len(counts) <= 1:
        return 1.0
    h = 0.0
    for c in counts.values():
        if c > 0:
            p = c / total
            h -= p * math.log(p)
    max_h = math.log(len(counts))
    return min(1.0, max(0.0, h / max_h)) if max_h > 0.0 else 1.0


def extract_style_vector(
    text: str,
    para_word_counts: list[float] | None = None,
    para_sent_means: list[float] | None = None,
) -> list[float]:
    """Exact match to `extract_style` in `src-tauri/src/ai_detector/mod.rs`."""
    words = tokenize_words(text)
    n = max(1, len(words))
    sents = split_sentences(text)

    # 1. Sentence-length distribution
    sent_lens = [float(len(tokenize_words(s))) for s in sents]
    s_mean, s_std = mean_std(sent_lens)
    sent_cv = min(1.5, max(0.0, s_std / s_mean)) if s_mean > 0.0 and len(sent_lens) >= 2 else 0.44
    sent_tail = (
        sum(1 for l in sent_lens if l <= 9.0 or l >= 32.0) / len(sent_lens)
        if sent_lens
        else 0.24
    )
    sent_sweet = (
        sum(1 for l in sent_lens if 16.0 <= l <= 26.0) / len(sent_lens)
        if sent_lens
        else 0.45
    )

    # 2. Vocabulary diversity (MATTR-50, Hapax, Guiraud)
    freq = Counter(words)
    vocab = max(1, len(freq))
    hapax = sum(1 for c in freq.values() if c == 1) / vocab
    guiraud = vocab / math.sqrt(n)
    win = min(50, n)
    if n <= win:
        mattr = vocab / n
    else:
        steps = min(n - win + 1, 400)
        stride = max(1, (n - win) // max(1, steps))
        total_ttr = 0.0
        cnt = 0
        start = 0
        while start + win <= n:
            total_ttr += len(set(words[start : start + win])) / win
            cnt += 1
            start += stride
        mattr = (total_ttr / cnt) if cnt > 0 else 0.74

    # 3. Function-word distribution
    func_counts: Counter[str] = Counter()
    func_total = 0
    ai_disc_count = 0
    for w in words:
        if w in FUNCTION_WORDS:
            func_counts[w] += 1
            func_total += 1
        if w in AI_DISCOURSE:
            ai_disc_count += 1
    ai_disc_rate = ai_disc_count / n
    if func_total > 1:
        f_ent = -sum((c / func_total) * math.log(c / func_total) for c in func_counts.values())
    else:
        f_ent = 3.65

    # 4. Repeated phrase patterns
    if len(words) >= 3:
        trigrams = Counter((words[i], words[i + 1], words[i + 2]) for i in range(len(words) - 2))
        rep_tri = sum(c - 1 for c in trigrams.values() if c >= 2)
        tri_rep = rep_tri / (len(words) - 2)
    else:
        tri_rep = 0.0

    openers: Counter[str] = Counter()
    for s in sents:
        sw = tokenize_words(s)
        if sw:
            openers[sw[0]] += 1
    dup_openers = sum(c - 1 for c in openers.values() if c >= 2)
    op_rep = (dup_openers / len(sents)) if len(sents) >= 2 else 0.14
    triad = (len(TRIAD_RE.findall(text)) / len(sents)) if sents else 0.0

    # 5. Paragraph consistency
    if para_word_counts is None or para_sent_means is None:
        paras = [p.strip() for p in text.split("\n\n") if len(tokenize_words(p)) >= 15]
        pwc = [float(len(tokenize_words(p))) for p in paras]
        psm = []
        for p in paras:
            sl = [float(len(tokenize_words(s))) for s in split_sentences(p)]
            pm, _ = mean_std(sl)
            if pm > 0.0:
                psm.append(pm)
    else:
        pwc = para_word_counts
        psm = para_sent_means

    if len(pwc) >= 3:
        pm, ps = mean_std(pwc)
        para_len_cv = min(1.5, max(0.0, ps / pm)) if pm > 0.0 else 0.42
    else:
        para_len_cv = 0.42
    if len(psm) >= 3:
        pm, ps = mean_std(psm)
        para_sc = min(1.5, max(0.0, ps / pm)) if pm > 0.0 else 0.22
    else:
        para_sc = 0.22

    # 6. Punctuation distribution
    colons = text.count(":")
    em_dashes = text.count("—") + text.count("--")
    parens = text.count("(")
    semis = text.count(";")
    punct_ai = ((colons + em_dashes) - (parens + semis)) / n

    # 7. Character & word n-gram entropy
    if len(words) >= 2:
        bigrams = Counter((words[i], words[i + 1]) for i in range(len(words) - 1))
        bg_ent = shannon_entropy_norm(bigrams, len(words) - 1)
    else:
        bg_ent = 1.0

    lc = text.lower()[:6000]
    if len(lc) >= 3:
        c3 = Counter(lc[i : i + 3] for i in range(len(lc) - 2))
        c3_ent = shannon_entropy_norm(c3, len(lc) - 2)
    else:
        c3_ent = 1.0

    return [
        sent_cv, sent_tail, sent_sweet, mattr, hapax, guiraud,
        ai_disc_rate, f_ent, tri_rep, op_rep, triad, para_len_cv, para_sc,
        punct_ai, bg_ent, c3_ent,
    ]


def drift_vec(sf: list[float]) -> list[float]:
    """Exact match to `StyleFeatures::drift_vec` in Rust."""
    return [
        sf[0],            # sent_cv
        sf[2],            # sent_sweet_spot
        sf[3],            # mattr_50
        sf[6] * 40.0,     # ai_discourse_rate * 40
        sf[10] * 2.0,     # triad_density * 2
        sf[13] * 25.0,    # punct_ai_ratio * 25
        sf[14],           # word_bigram_entropy
        sf[15],           # char_trigram_entropy
    ]


def cosine_distance(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = sum(x * x for x in a)
    nb = sum(y * y for y in b)
    if na <= 1e-9 or nb <= 1e-9:
        return 0.0
    cos = max(-1.0, min(1.0, dot / (math.sqrt(na) * math.sqrt(nb))))
    return max(0.0, min(1.0, 1.0 - cos))


def sigmoid(z: float) -> float:
    if z >= 35.0:
        return 1.0 - 1e-15
    if z <= -35.0:
        return 1e-15
    return 1.0 / (1.0 + math.exp(-z))


# ---------------------------------------------------------------------------
# N-gram Extraction (matching Rust word 1-3-grams & char 3-5-grams)
# ---------------------------------------------------------------------------

# Generic single-word stopwords excluded as standalone unigrams (multi-word
# discourse phrases containing them, e.g. "in the realm" or "we found", are kept).
BARE_STOPWORDS = frozenset({
    "the", "a", "an", "of", "in", "to", "for", "with", "on", "at", "from", "by",
    "is", "are", "was", "were", "be", "been", "being", "that", "this", "these",
    "those", "it", "its", "we", "our", "us", "they", "their", "them", "he", "she",
    "and", "or", "but", "while", "between", "into", "through", "over", "under",
    "which", "who", "whom", "what", "when", "where", "how", "why", "as", "than",
    "can", "may", "might", "will", "would", "should", "could", "must", "has",
    "have", "had", "do", "does", "did", "not", "no", "nor", "all", "any", "some",
    "each", "every", "both", "more", "most", "such", "also", "only", "just",
    "even", "very", "about", "across", "within", "during", "after", "before",
    "about", "above", "below", "up", "down", "out", "off", "again", "then",
    "once", "here", "there", "so", "too", "own", "same", "other", "one", "two",
    "three", "four", "five", "p", "n", "x", "c", "s", "b", "et", "al", "vs",
})

BARE_CHAR_STOP_PATTERNS = frozenset({
    " the", "the ", " the ", " and", "and ", " and ", " of ", " in ", " to ",
    " for", "for ", " for ", " we ", " our", "our ", " our ", " is ", " are",
    "are ", " that", "that ", " this", "this ", " with", "with ", " from",
    "from ", " on ", " as ", " by ", " be ", " it ", " an ", " or ", " at ",
})


def _valid_word_ngram(term: str) -> bool:
    parts = term.split(" ")
    if len(parts) == 1:
        w = parts[0]
        if len(w) <= 2 or w in BARE_STOPWORDS:
            return False
        return True
    # For 2- and 3-grams, reject if ALL tokens are generic stopwords unless it's a
    # known structural/discourse pattern (e.g. "not only", "but also", "it is")
    if all(p in BARE_STOPWORDS for p in parts):
        return term in {
            "not only", "but also", "on the other", "in our", "in this",
            "in order to", "as well as", "such as", "due to", "whether the",
        }
    return True


def extract_word_ngrams(text: str) -> Counter[str]:
    words = tokenize_words(text)
    counts: Counter[str] = Counter()
    nw = len(words)
    for w in words:
        if _valid_word_ngram(w):
            counts[w] += 1
    for i in range(nw - 1):
        bg = f"{words[i]} {words[i + 1]}"
        if _valid_word_ngram(bg):
            counts[bg] += 1
    for i in range(nw - 2):
        tg = f"{words[i]} {words[i + 1]} {words[i + 2]}"
        if _valid_word_ngram(tg):
            counts[tg] += 1
    return counts


def _valid_char_ngram(g: str) -> bool:
    # Reject pure whitespace, digits, newlines, or trivial function-word slices
    if "\n" in g or "\r" in g or "\t" in g:
        return False
    if g in BARE_CHAR_STOP_PATTERNS:
        return False
    if any(c.isdigit() for c in g):
        return False
    if g.startswith("  ") or g.endswith("  "):
        return False
    has_punct = any(c in ("—", "-", ":", ";", "(", ")") for c in g)
    if has_punct:
        # Keep genuine punctuation/citation/em-dash patterns (e.g. " — ", ": ", " (e.g", "; ")
        return True
    # For pure alphabetic char n-grams, require clean 4-5 char morphological stems
    # (no stray spaces or commas like "y, th" or "s a ") so attributions stay crisp!
    return len(g) >= 4 and g.isalpha()


def extract_char_ngrams_all(text: str) -> Counter[str]:
    lower = text.lower()
    counts: Counter[str] = Counter()
    n = len(lower)
    for k in (3, 4, 5):
        for i in range(n - k + 1):
            g = lower[i : i + k]
            if _valid_char_ngram(g):
                counts[g] += 1
    return counts


def build_candidate_vocab(
    records: list[dict],
    min_df: int,
    max_df_ratio: float,
    min_domains: int,
    max_word_candidates: int,
    max_char_candidates: int,
) -> tuple[dict[str, float], dict[str, float]]:
    """Build domain-agnostic candidate word (1-3) and char (3-5) IDF tables."""
    n_docs = len(records)
    has_domains = all("domain" in r and r["domain"] for r in records)
    eff_min_domains = min_domains if has_domains else 0

    w_df: Counter[str] = Counter()
    w_pos: Counter[str] = Counter()
    w_dom: dict[str, set[str]] = defaultdict(set)

    c_df: Counter[str] = Counter()
    c_pos: Counter[str] = Counter()
    c_dom: dict[str, set[str]] = defaultdict(set)

    n_pos_docs = sum(1 for r in records if r["label"] == 1)
    n_neg_docs = max(1, n_docs - n_pos_docs)
    n_pos_docs = max(1, n_pos_docs)

    for rec in records:
        txt = rec["text"]
        lbl = rec["label"]
        dom = rec.get("domain", "")

        wc = extract_word_ngrams(txt)
        for term in wc:
            w_df[term] += 1
            if lbl == 1:
                w_pos[term] += 1
            if eff_min_domains:
                w_dom[term].add(dom)

        cc = extract_char_ngrams_all(txt)
        for term in cc:
            c_df[term] += 1
            if lbl == 1:
                c_pos[term] += 1
            if eff_min_domains:
                c_dom[term].add(dom)

    max_df = int(n_docs * max_df_ratio)

    def select_top(
        df_map: Counter[str],
        pos_map: Counter[str],
        dom_map: dict[str, set[str]],
        limit: int,
    ) -> dict[str, float]:
        scored: list[tuple[float, str, float]] = []
        for term, df in df_map.items():
            if df < min_df or df > max_df:
                continue
            if eff_min_domains and len(dom_map[term]) < eff_min_domains:
                continue
            # Smoothed log-odds * sqrt(df) discriminability score for candidate pre-filtering
            p1 = (pos_map[term] + 1.0) / (n_pos_docs + 2.0)
            p0 = ((df - pos_map[term]) + 1.0) / (n_neg_docs + 2.0)
            mi_proxy = abs(math.log(p1 / p0)) * math.sqrt(min(df, n_docs - df + 1))
            idf = math.log((1.0 + n_docs) / (1.0 + df)) + 1.0
            scored.append((mi_proxy, term, idf))
        scored.sort(key=lambda x: x[0], reverse=True)
        return {term: idf for _, term, idf in scored[:limit]}

    word_idfs = select_top(w_df, w_pos, w_dom, max_word_candidates)
    char_idfs = select_top(c_df, c_pos, c_dom, max_char_candidates)
    return word_idfs, char_idfs


def build_exact_rust_features(
    texts: list[str],
    word_list: list[str],
    word_idfs: dict[str, float],
    char_list: list[str],
    char_idfs: dict[str, float],
    style_means: list[float],
    style_stds: list[float],
    word_train_scale: float = 1.0,
    char_train_scale: float = 1.0,
    style_train_scale: float = 1.0,
) -> list[list[tuple[int, float]]]:
    """Build sparse feature rows matching `score_tfidf` + `score_stylometry`
    in `src-tauri/src/ai_detector/mod.rs` to exact floating-point parity, with
    optional balanced branch scaling during L2-regularized fitting."""
    w_idx = {t: i for i, t in enumerate(word_list)}
    nw = len(word_list)
    nc = len(char_list)
    style_offset = nw + nc

    rows: list[list[tuple[int, float]]] = []
    for text in texts:
        # Exact word 1-3-grams
        words = tokenize_words(text)
        tf_w: Counter[str] = Counter()
        for w in words:
            if w in w_idx:
                tf_w[w] += 1
        for i in range(len(words) - 1):
            bg = f"{words[i]} {words[i + 1]}"
            if bg in w_idx:
                tf_w[bg] += 1
        for i in range(len(words) - 2):
            tg = f"{words[i]} {words[i + 1]} {words[i + 2]}"
            if tg in w_idx:
                tf_w[tg] += 1

        # Exact char n-grams using non-overlapping str.count (same as Rust str::matches)
        lower = text.lower()
        raw_word_tfidf: list[tuple[int, float]] = []
        raw_char_tfidf: list[tuple[int, float]] = []
        norm_sq = NORM_SMOOTH_SQ
        for term, cnt in tf_w.items():
            val = (1.0 + math.log(cnt)) * word_idfs[term]
            norm_sq += val * val
            raw_word_tfidf.append((w_idx[term], val))

        for ci, c_term in enumerate(char_list):
            cnt = lower.count(c_term)
            if cnt > 0:
                val = (1.0 + math.log(cnt)) * char_idfs[c_term]
                norm_sq += val * val
                raw_char_tfidf.append((nw + ci, val))

        norm = math.sqrt(norm_sq)
        w_mult = word_train_scale / norm
        c_mult = char_train_scale / norm
        row: list[tuple[int, float]] = [(idx, val * w_mult) for idx, val in raw_word_tfidf]
        row.extend((idx, val * c_mult) for idx, val in raw_char_tfidf)

        # Exact 16-dim stylometry z-scores clamped to [-3, 3]
        sf = extract_style_vector(text)
        for si, val in enumerate(sf):
            z = (val - style_means[si]) / max(style_stds[si], 1e-6)
            z = max(-MAX_Z_CLAMP, min(MAX_Z_CLAMP, z)) * style_train_scale
            if z != 0.0:
                row.append((style_offset + si, z))

        rows.append(row)
    return rows


# ---------------------------------------------------------------------------
# Pure-Python Sparse L-BFGS L2-Regularized Logistic Regression
# ---------------------------------------------------------------------------

def fit_lr_pure_lbfgs(
    rows: list[list[tuple[int, float]]],
    labels: list[int],
    n_features: int,
    C: float = 1.0,
    max_iter: int = 80,
    tol: float = 1e-5,
    sample_weights: list[float] | None = None,
    feature_l2_mult: list[float] | None = None,
) -> tuple[list[float], float]:
    """Minimize L2-regularized binary cross-entropy using Limited-Memory BFGS (m=10).

    Objective (matching scikit-learn's LogisticRegression up to constant scaling):
        J(w, b) = sum_i s_i * log(1 + exp(-y_signed_i * (w·x_i + b)))
                  + (0.5 / C) * sum_j mult_j * w_j^2
    """
    n = len(rows)
    if sample_weights is None:
        n_pos = max(1, sum(labels))
        n_neg = max(1, n - n_pos)
        w_pos = n / (2.0 * n_pos)
        w_neg = n / (2.0 * n_neg)
        sw = [w_pos if y == 1 else w_neg for y in labels]
    else:
        sw = sample_weights

    # Parameter vector theta = [w_0, ..., w_{d-1}, bias]
    d = n_features + 1
    theta = [0.0] * d
    inv_c = 1.0 / max(C, 1e-6)
    fmult = feature_l2_mult if feature_l2_mult is not None else [1.0] * n_features

    def loss_and_grad(th: list[float]) -> tuple[float, list[float]]:
        loss = 0.0
        grad = [0.0] * d
        b = th[n_features]
        for row, y, s_w in zip(rows, labels, sw):
            z = b
            for idx, val in row:
                z += th[idx] * val
            # Numerically stable logistic loss & residual
            if y == 1:
                if z >= 0.0:
                    e = math.exp(-z)
                    loss += s_w * math.log1p(e)
                    p = 1.0 / (1.0 + e)
                else:
                    e = math.exp(z)
                    loss += s_w * (-z + math.log1p(e))
                    p = e / (1.0 + e)
            else:
                if z >= 0.0:
                    e = math.exp(-z)
                    loss += s_w * (z + math.log1p(e))
                    p = 1.0 / (1.0 + e)
                else:
                    e = math.exp(z)
                    loss += s_w * math.log1p(e)
                    p = e / (1.0 + e)
            diff = s_w * (p - y)
            grad[n_features] += diff
            for idx, val in row:
                grad[idx] += diff * val

        # L2 regularization on weights (not bias)
        reg = 0.0
        for j in range(n_features):
            wj = th[j]
            if wj != 0.0:
                r = inv_c * fmult[j]
                reg += 0.5 * r * wj * wj
                grad[j] += r * wj
        return loss + reg, grad

    def dot(a: list[float], b: list[float]) -> float:
        return sum(x * y for x, y in zip(a, b))

    f_val, g = loss_and_grad(theta)
    s_hist: list[list[float]] = []
    y_hist: list[list[float]] = []
    rho_hist: list[float] = []
    m_mem = 10

    for _ in range(max_iter):
        gnorm = math.sqrt(dot(g, g))
        if gnorm < tol * max(1.0, abs(f_val)):
            break

        # Two-loop L-BFGS recursion for search direction p = -H_k * g
        q = list(g)
        k_hist = len(s_hist)
        alphas = [0.0] * k_hist
        for i in range(k_hist - 1, -1, -1):
            a = rho_hist[i] * dot(s_hist[i], q)
            alphas[i] = a
            yi = y_hist[i]
            for j in range(d):
                q[j] -= a * yi[j]

        if k_hist > 0:
            yy = dot(y_hist[-1], y_hist[-1])
            sy = dot(s_hist[-1], y_hist[-1])
            gamma = (sy / yy) if yy > 1e-18 else 1.0
        else:
            gamma = 1.0 / max(1.0, gnorm)

        r = [gamma * qj for qj in q]
        for i in range(k_hist):
            beta = rho_hist[i] * dot(y_hist[i], r)
            diff_ab = alphas[i] - beta
            si = s_hist[i]
            for j in range(d):
                r[j] += si[j] * diff_ab

        direction = [-rj for rj in r]
        dg = dot(direction, g)
        if dg >= 0.0:
            direction = [-gj for gj in g]
            dg = -gnorm * gnorm

        # Armijo backtracking line search
        step = 1.0
        accepted = False
        new_theta = theta
        new_f = f_val
        new_g = g
        for _ls in range(25):
            cand = [theta[j] + step * direction[j] for j in range(d)]
            cf, cg = loss_and_grad(cand)
            if cf <= f_val + 1e-4 * step * dg:
                new_theta, new_f, new_g = cand, cf, cg
                accepted = True
                break
            step *= 0.5
        if not accepted:
            break

        s_vec = [new_theta[j] - theta[j] for j in range(d)]
        y_vec = [new_g[j] - g[j] for j in range(d)]
        sy = dot(s_vec, y_vec)
        if sy > 1e-12:
            if len(s_hist) >= m_mem:
                s_hist.pop(0)
                y_hist.pop(0)
                rho_hist.pop(0)
            s_hist.append(s_vec)
            y_hist.append(y_vec)
            rho_hist.append(1.0 / sy)

        theta, f_val, g = new_theta, new_f, new_g

    return theta[:n_features], theta[n_features]


def fit_lr_sklearn(
    rows: list[list[tuple[int, float]]],
    labels: list[int],
    n_features: int,
    C: float = 1.0,
    sample_weights: list[float] | None = None,
) -> tuple[list[float], float]:
    """Fit L2-regularized Logistic Regression via scikit-learn."""
    indptr = [0]
    indices: list[int] = []
    data: list[float] = []
    for row in rows:
        for idx, val in row:
            indices.append(idx)
            data.append(val)
        indptr.append(len(indices))
    X = csr_matrix((data, indices, indptr), shape=(len(rows), n_features), dtype=np.float64)
    y = np.asarray(labels, dtype=np.int32)
    clf = SklearnLR(
        C=C,
        max_iter=1000,
        class_weight=None if sample_weights is not None else "balanced",
        solver="lbfgs",
    )
    clf.fit(X, y, sample_weight=sample_weights)
    return [float(x) for x in clf.coef_[0]], float(clf.intercept_[0])


def fit_lr(
    rows: list[list[tuple[int, float]]],
    labels: list[int],
    n_features: int,
    backend: str,
    C: float,
    sample_weights: list[float] | None = None,
) -> tuple[list[float], float]:
    if backend == "sklearn" or (backend == "auto" and HAS_SKLEARN):
        return fit_lr_sklearn(rows, labels, n_features, C=C, sample_weights=sample_weights)
    return fit_lr_pure_lbfgs(rows, labels, n_features, C=C, sample_weights=sample_weights)


# ---------------------------------------------------------------------------
# Exact Rust Runtime Simulator (`analyze_blocks` parity)
# ---------------------------------------------------------------------------

def score_tfidf_model(text: str, model: dict[str, Any]) -> tuple[float, list[tuple[str, float]]]:
    words = tokenize_words(text)
    wmap = model["wordNgrams"]
    cmap = model["charNgrams"]

    tf_w: Counter[str] = Counter()
    for w in words:
        if w in wmap:
            tf_w[w] += 1
    for i in range(len(words) - 1):
        bg = f"{words[i]} {words[i + 1]}"
        if bg in wmap:
            tf_w[bg] += 1
    for i in range(len(words) - 2):
        tg = f"{words[i]} {words[i + 1]} {words[i + 2]}"
        if tg in wmap:
            tf_w[tg] += 1

    lower = text.lower()
    norm_sq = NORM_SMOOTH_SQ
    raw_terms: list[tuple[str, float, float]] = []
    for term, cnt in tf_w.items():
        nw = wmap[term]
        tfidf = (1.0 + math.log(cnt)) * nw["idf"]
        norm_sq += tfidf * tfidf
        raw_terms.append((term, tfidf, nw["weight"]))
    for term, nw in cmap.items():
        cnt = lower.count(term)
        if cnt > 0:
            tfidf = (1.0 + math.log(cnt)) * nw["idf"]
            norm_sq += tfidf * tfidf
            raw_terms.append((term, tfidf, nw["weight"]))

    norm = math.sqrt(norm_sq)
    dot = 0.0
    contribs: list[tuple[str, float]] = []
    for term, tfidf, weight in raw_terms:
        c = (tfidf / norm) * weight
        dot += c
        contribs.append((term, c))
    contribs.sort(key=lambda x: x[1], reverse=True)
    return dot * model["tfidfScale"], contribs


def score_stylometry_model(sf: list[float], model: dict[str, Any]) -> float:
    total = 0.0
    st_map = model["stylometry"]
    for name, val in zip(STYLE_NAMES, sf):
        st = st_map.get(name)
        if st is not None:
            z = (val - st["mean"]) / max(st["std"], 1e-6)
            z = max(-MAX_Z_CLAMP, min(MAX_Z_CLAMP, z))
            total += z * st["weight"]
    return total


def simulate_rust_score(text: str, model: dict[str, Any]) -> tuple[float, float, list[float]]:
    """Simulate `analyze_blocks` in `src-tauri/src/ai_detector/mod.rs`.

    Returns:
      (fused_prob, doc_raw_logit_without_bias, block_raw_logits_without_bias)
    """
    blocks = [p.strip() for p in text.split("\n\n") if len(tokenize_words(p)) >= 18]
    if not blocks:
        blocks = [text.strip()]

    full_text = "\n\n".join(blocks)
    para_word_counts = [float(len(tokenize_words(b))) for b in blocks]
    para_sent_means: list[float] = []
    block_styles: list[list[float]] = []
    for b in blocks:
        sl = [float(len(tokenize_words(s))) for s in split_sentences(b)]
        m, _ = mean_std(sl)
        if m > 0.0:
            para_sent_means.append(m)
        block_styles.append(extract_style_vector(b, [], []))

    doc_vec = [0.0] * 8
    for bs in block_styles:
        dv = drift_vec(bs)
        for i in range(8):
            doc_vec[i] += dv[i]
    if block_styles:
        doc_vec = [x / len(block_styles) for x in doc_vec]

    doc_style = extract_style_vector(full_text, para_word_counts, para_sent_means)
    doc_tfidf, _ = score_tfidf_model(full_text, model)
    doc_style_logit = score_stylometry_model(doc_style, model)
    doc_linear = doc_tfidf + doc_style_logit
    doc_prob = sigmoid(model["bias"] + doc_linear)

    weighted_block_prob = 0.0
    weight_sum = 0.0
    block_linears: list[float] = []
    for idx, b in enumerate(blocks):
        bw = para_word_counts[idx]
        if bw < 20.0:
            continue
        b_tfidf, _ = score_tfidf_model(b, model)
        b_style_logit = score_stylometry_model(block_styles[idx], model)
        drift = cosine_distance(drift_vec(block_styles[idx]), doc_vec) if len(blocks) >= 3 else 0.0
        drift_boost = (
            (drift - 0.12) * model["driftWeight"] * 3.0
            if (b_tfidf + b_style_logit) > 0.25 and drift > 0.12
            else 0.0
        )
        lin = b_tfidf + b_style_logit + drift_boost
        block_linears.append(lin)
        weighted_block_prob += sigmoid(model["bias"] + lin) * bw
        weight_sum += bw

    block_avg_prob = (weighted_block_prob / weight_sum) if weight_sum > 0.0 else doc_prob
    fused_prob = 0.55 * doc_prob + 0.45 * block_avg_prob
    return fused_prob, doc_linear, block_linears


# ---------------------------------------------------------------------------
# Platt / Temperature Calibration (pure Python Newton / L-BFGS)
# ---------------------------------------------------------------------------

def fit_platt_calibration(
    cal_records: list[dict],
    model: dict[str, Any],
    human_fp_weight: float = 1.45,
    temp_min: float = 0.35,
    temp_max: float = 1.25,
) -> tuple[float, float]:
    """Fit Platt scaling (a, b) on held-out calibration records so that
    `sigmoid(a * raw_logit + b)` is well-calibrated on the exact Rust
    document + block scoring distribution, with extra weight on avoiding
    human & non-native human false positives."""
    logits: list[float] = []
    targets: list[float] = []
    weights: list[float] = []

    raw_bias = model["bias"]
    for rec in cal_records:
        _, doc_lin, blk_lins = simulate_rust_score(rec["text"], model)
        # Represent effective fused logit (weighted average of doc & blocks)
        blk_mean = (sum(blk_lins) / len(blk_lins)) if blk_lins else doc_lin
        eff_logit = raw_bias + 0.55 * doc_lin + 0.45 * blk_mean
        y = int(rec["label"])
        # Platt target smoothing prevents infinite slopes on linearly separable data
        t = 0.96 if y == 1 else 0.04
        w = 1.0
        if y == 0:
            w = human_fp_weight * (1.25 if rec.get("subgroup") == "human_non_native" else 1.0)
        logits.append(eff_logit)
        targets.append(t)
        weights.append(w)

    # Optimize 2-parameter (a, b) via damped Newton steps with gentle L2 prior
    a = 0.65
    b = 0.0
    for _ in range(40):
        g_a = 0.0
        g_b = 0.0
        h_aa = 0.0
        h_ab = 0.0
        h_bb = 0.0
        for z, t, w in zip(logits, targets, weights):
            p = sigmoid(a * z + b)
            diff = w * (p - t)
            pq = w * max(p * (1.0 - p), 1e-6)
            g_a += diff * z
            g_b += diff
            h_aa += pq * z * z
            h_ab += pq * z
            h_bb += pq
        # Mild regularization toward well-behaved temperature (a ~ 0.65, b ~ -0.15)
        reg_a = 1.5
        reg_b = 0.5
        g_a += reg_a * (a - 0.65)
        g_b += reg_b * (b + 0.15)
        h_aa += reg_a
        h_bb += reg_b

        det = h_aa * h_bb - h_ab * h_ab
        if abs(det) < 1e-12:
            break
        da = (h_bb * g_a - h_ab * g_b) / det
        db = (-h_ab * g_a + h_aa * g_b) / det
        a = max(temp_min, min(temp_max, a - da))
        b = max(-2.0, min(2.0, b - db))
        if abs(da) + abs(db) < 1e-6:
            break

    return a, b


# ---------------------------------------------------------------------------
# Pure-Python Held-Out Metrics (ROC-AUC, Precision, Recall, FPR, Subgroups)
# ---------------------------------------------------------------------------

def compute_roc_auc(labels: list[int], scores: list[float]) -> float:
    pairs = sorted(zip(scores, labels), key=lambda x: x[0])
    n_pos = sum(labels)
    n_neg = len(labels) - n_pos
    if n_pos == 0 or n_neg == 0:
        return 0.5
    # Exact Mann-Whitney U with tie averaging
    rank_sum_pos = 0.0
    i = 0
    n = len(pairs)
    while i < n:
        j = i
        while j + 1 < n and pairs[j + 1][0] == pairs[i][0]:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            if pairs[k][1] == 1:
                rank_sum_pos += avg_rank
        i = j + 1
    u = rank_sum_pos - n_pos * (n_pos + 1) / 2.0
    return u / (n_pos * n_neg)


def evaluate_model(
    records: list[dict],
    model: dict[str, Any],
    title: str,
) -> dict[str, Any]:
    probs: list[float] = []
    pcts: list[int] = []
    labels: list[int] = []

    by_subgroup: dict[str, list[int]] = defaultdict(list)
    by_domain: dict[str, dict[int, list[int]]] = defaultdict(lambda: {0: [], 1: []})

    for rec in records:
        p, _, _ = simulate_rust_score(rec["text"], model)
        pct = int(max(0, min(100, round(p * 100.0))))
        lbl = int(rec["label"])
        probs.append(p)
        pcts.append(pct)
        labels.append(lbl)
        by_subgroup[rec.get("subgroup", f"label_{lbl}")].append(pct)
        by_domain[rec.get("domain", "unknown")][lbl].append(pct)

    auc = compute_roc_auc(labels, probs)
    tp = sum(1 for y, s in zip(labels, pcts) if y == 1 and s >= 50)
    fp = sum(1 for y, s in zip(labels, pcts) if y == 0 and s >= 50)
    tn = sum(1 for y, s in zip(labels, pcts) if y == 0 and s < 50)
    fn = sum(1 for y, s in zip(labels, pcts) if y == 1 and s < 50)

    prec = tp / max(1, tp + fp)
    rec_rate = tp / max(1, tp + fn)
    f1 = 2 * prec * rec_rate / max(1e-9, prec + rec_rate)
    human_fpr = fp / max(1, fp + tn)
    human_ge35 = sum(1 for y, s in zip(labels, pcts) if y == 0 and s >= 35) / max(1, fp + tn)
    ai_ge65 = sum(1 for y, s in zip(labels, pcts) if y == 1 and s >= 65) / max(1, tp + fn)

    nn_scores = by_subgroup.get("human_non_native", [])
    nn_fpr = (sum(1 for s in nn_scores if s >= 50) / len(nn_scores)) if nn_scores else 0.0
    nn_ge35 = (sum(1 for s in nn_scores if s >= 35) / len(nn_scores)) if nn_scores else 0.0

    print(f"\n=== {title} (n={len(records)}) ===")
    print(f"  ROC-AUC            : {auc:.4f}")
    print(f"  Precision (@50%)   : {prec:.4f}   Recall (@50%) : {rec_rate:.4f}   F1 : {f1:.4f}")
    print(f"  Human FPR (@50%)   : {human_fpr*100:.2f}%   Human >=35%  : {human_ge35*100:.2f}%")
    if nn_scores:
        print(
            f"  Non-Native FPR@50% : {nn_fpr*100:.2f}%   Non-Native >=35%: {nn_ge35*100:.2f}%  "
            f"(mean={sum(nn_scores)/len(nn_scores):.1f}%, max={max(nn_scores)}%)"
        )
    print(f"  AI >=65% Recall    : {ai_ge65*100:.2f}%")

    print("  Subgroup score breakdown (0-100 scale):")
    for sg in sorted(by_subgroup):
        vals = sorted(by_subgroup[sg])
        mean_v = sum(vals) / len(vals)
        med_v = vals[len(vals) // 2]
        p90_v = vals[min(len(vals) - 1, int(0.9 * len(vals)))]
        print(
            f"    {sg:22s} (n={len(vals):3d}): mean={mean_v:5.1f}%  med={med_v:3d}%  "
            f"p90={p90_v:3d}%  min={vals[0]:3d}%  max={vals[-1]:3d}%"
        )

    if len(by_domain) > 1:
        print("  Per-domain mean scores (Human vs AI):")
        for dom in sorted(by_domain):
            hs = by_domain[dom][0]
            ais = by_domain[dom][1]
            hm = (sum(hs) / len(hs)) if hs else float("nan")
            am = (sum(ais) / len(ais)) if ais else float("nan")
            print(f"    {dom:14s}: human_mean={hm:5.1f}% (n={len(hs):2d})  |  ai_mean={am:5.1f}% (n={len(ais):2d})")

    return {
        "roc_auc": auc,
        "precision": prec,
        "recall": rec_rate,
        "f1": f1,
        "human_fpr": human_fpr,
        "non_native_fpr": nn_fpr,
        "ai_ge65": ai_ge65,
    }


# ---------------------------------------------------------------------------
# Compact JSON Serialization & Size Budget Enforcement (< 400 KB)
# ---------------------------------------------------------------------------

def serialize_model_compact(model: dict[str, Any]) -> str:
    """Compact yet cleanly diffable JSON matching `HybridModel` schema."""
    lines = [
        "{",
        f'  "version": {json.dumps(model["version"])},',
        f'  "bias": {model["bias"]},',
        f'  "tfidfScale": {model["tfidfScale"]},',
        f'  "driftWeight": {model["driftWeight"]},',
    ]

    def dump_map(key: str, mapping: dict[str, dict[str, float]], trailing_comma: bool) -> None:
        lines.append(f'  "{key}": {{')
        items = list(mapping.items())
        for idx, (k, v) in enumerate(items):
            comma = "," if idx + 1 < len(items) else ""
            val_s = json.dumps(v, separators=(",", ":"))
            lines.append(f"    {json.dumps(k)}:{val_s}{comma}")
        lines.append("  }," if trailing_comma else "  }")

    dump_map("wordNgrams", model["wordNgrams"], trailing_comma=True)
    dump_map("charNgrams", model["charNgrams"], trailing_comma=True)
    dump_map("stylometry", model["stylometry"], trailing_comma=False)
    lines.append("}")
    return "\n".join(lines) + "\n"


def stratified_split_records(
    records: list[dict], seed: int = 42
) -> tuple[list[dict], list[dict], list[dict]]:
    """Use pre-assigned leak-free `split` field if present; otherwise perform a
    deterministic stratified 70/15/15 split."""
    if all(r.get("split") in ("train", "cal", "test") for r in records):
        tr = [r for r in records if r["split"] == "train"]
        ca = [r for r in records if r["split"] == "cal"]
        te = [r for r in records if r["split"] == "test"]
        if tr and ca and te:
            return tr, ca, te

    rng = random.Random(seed)
    by_lbl: dict[int, list[dict]] = defaultdict(list)
    for r in records:
        by_lbl[int(r["label"])].append(r)

    tr, ca, te = [], [], []
    for grp in by_lbl.values():
        g = list(grp)
        rng.shuffle(g)
        n = len(g)
        n_tr = int(n * 0.70)
        n_ca = int(n * 0.15)
        tr.extend(g[:n_tr])
        ca.extend(g[n_tr : n_tr + n_ca])
        te.extend(g[n_tr + n_ca :])
    return tr, ca, te


def build_and_calibrate_model(
    train_recs: list[dict],
    cal_recs: list[dict],
    word_list: list[str],
    word_idfs: dict[str, float],
    char_list: list[str],
    char_idfs: dict[str, float],
    style_means: list[float],
    style_stds: list[float],
    backend: str,
    C: float,
    human_fp_weight: float,
    word_train_scale: float,
    char_train_scale: float,
    style_train_scale: float,
) -> dict[str, Any]:
    """Stage-2 exact-runtime refit + Stage-3 Platt calibration."""
    tr_texts = [r["text"] for r in train_recs]
    tr_labels = [int(r["label"]) for r in train_recs]

    # Up-weight non-native human documents during fitting so legitimate ESL
    # academic connectors are never over-penalized as AI markers.
    sample_weights = [
        1.45 if (int(r["label"]) == 0 and r.get("subgroup") == "human_non_native") else 1.0
        for r in train_recs
    ]

    X_tr = build_exact_rust_features(
        tr_texts,
        word_list,
        word_idfs,
        char_list,
        char_idfs,
        style_means,
        style_stds,
        word_train_scale=word_train_scale,
        char_train_scale=char_train_scale,
        style_train_scale=style_train_scale,
    )
    nw = len(word_list)
    nc = len(char_list)
    n_feat = nw + nc + len(STYLE_NAMES)

    coefs, bias = fit_lr(X_tr, tr_labels, n_feat, backend=backend, C=C, sample_weights=sample_weights)

    # Unscale learned weights back to exact Rust runtime feature coordinates
    raw_model = {
        "version": MODEL_VERSION,
        "bias": bias,
        "tfidfScale": 1.0,
        "driftWeight": DEFAULT_DRIFT_WEIGHT,
        "wordNgrams": {
            word_list[i]: {
                "idf": word_idfs[word_list[i]],
                "weight": coefs[i] * word_train_scale,
            }
            for i in range(nw)
        },
        "charNgrams": {
            char_list[i]: {
                "idf": char_idfs[char_list[i]],
                "weight": coefs[nw + i] * char_train_scale,
            }
            for i in range(nc)
        },
        "stylometry": {
            STYLE_NAMES[i]: {
                "mean": style_means[i],
                "std": style_stds[i],
                "weight": coefs[nw + nc + i] * style_train_scale,
            }
            for i in range(len(STYLE_NAMES))
        },
    }

    # Stage-3 Platt temperature calibration on held-out calibration split
    a, b = fit_platt_calibration(cal_recs, raw_model, human_fp_weight=human_fp_weight)

    # Compute exact display-alignment factor `disp` so `(tfidf / norm) * (disp * w)`
    # surfaces crisp top AI phrases above Rust's >0.08 / >0.12 UI attribution thresholds
    # while `tfidfScale = 1 / disp` keeps `dot * tfidfScale` 100% invariant!
    temp_model = {
        "version": MODEL_VERSION,
        "bias": a * bias + b,
        "tfidfScale": 1.0,
        "driftWeight": DEFAULT_DRIFT_WEIGHT,
        "wordNgrams": {
            t: {"idf": obj["idf"], "weight": a * obj["weight"]}
            for t, obj in raw_model["wordNgrams"].items()
        },
        "charNgrams": {
            t: {"idf": obj["idf"], "weight": a * obj["weight"]}
            for t, obj in raw_model["charNgrams"].items()
        },
        "stylometry": raw_model["stylometry"],
    }
    top_ai_contribs: list[float] = []
    for rec in cal_recs:
        if int(rec["label"]) == 1:
            _, contribs = score_tfidf_model(rec["text"], temp_model)
            if contribs and contribs[0][1] > 0:
                top_ai_contribs.append(contribs[0][1])
    if top_ai_contribs:
        top_ai_contribs.sort()
        med_top = top_ai_contribs[len(top_ai_contribs) // 2]
        disp = max(1.0, min(3.2, 0.16 / max(med_top, 1e-4)))
    else:
        disp = 1.0
    tfidf_scale_out = round(1.0 / disp, 5)
    eff_w_mult = a / tfidf_scale_out  # guarantees eff_w_mult * tfidf_scale_out == a exactly

    cal_model = {
        "version": MODEL_VERSION,
        "bias": round(a * bias + b, 5),
        "tfidfScale": tfidf_scale_out,
        "driftWeight": DEFAULT_DRIFT_WEIGHT,
        "wordNgrams": {
            term: {"idf": round(nw_obj["idf"], 4), "weight": round(eff_w_mult * nw_obj["weight"], 4)}
            for term, nw_obj in sorted(
                raw_model["wordNgrams"].items(),
                key=lambda kv: abs(kv[1]["weight"]),
                reverse=True,
            )
            if abs(a * nw_obj["weight"]) >= 0.03
        },
        "charNgrams": {
            term: {"idf": round(nw_obj["idf"], 4), "weight": round(eff_w_mult * nw_obj["weight"], 4)}
            for term, nw_obj in sorted(
                raw_model["charNgrams"].items(),
                key=lambda kv: abs(kv[1]["weight"]),
                reverse=True,
            )
            if abs(a * nw_obj["weight"]) >= 0.03
        },
        "stylometry": {
            name: {
                "mean": round(st["mean"], 5),
                "std": round(max(st["std"], 1e-4), 5),
                "weight": round(a * st["weight"], 5),
            }
            for name, st in raw_model["stylometry"].items()
        },
    }
    print(
        f"Platt calibration: a={a:.4f}, b={b:+.4f}, tfidfScale={tfidf_scale_out:.4f} "
        f"(disp={1.0/tfidf_scale_out:.2f}x) -> calibrated bias={cal_model['bias']:+.5f}"
    )
    return cal_model


def main() -> None:
    t0 = time.perf_counter()
    ap = argparse.ArgumentParser(description="Train & calibrate universal academic AI detector model.json (v2).")
    ap.add_argument("--dataset", required=True, type=Path, help="Input JSONL dataset.")
    ap.add_argument("--out", required=True, type=Path, help="Output model.json path.")
    ap.add_argument("--backend", choices=("auto", "sklearn", "pure"), default="auto")
    ap.add_argument("--max-word-features", type=int, default=850)
    ap.add_argument("--max-char-features", type=int, default=300)
    ap.add_argument("--min-df", type=int, default=8)
    ap.add_argument("--min-domains", type=int, default=3, help="Min distinct domains for universal n-grams.")
    ap.add_argument("--C", type=float, default=1.6, help="Inverse L2 regularization strength.")
    ap.add_argument("--word-train-scale", type=float, default=7.0, help="Word n-gram scale during L2 fit.")
    ap.add_argument("--char-train-scale", type=float, default=3.2, help="Char n-gram scale during L2 fit.")
    ap.add_argument("--style-train-scale", type=float, default=0.78, help="Stylometry branch scale during L2 fit.")
    ap.add_argument("--human-fp-weight", type=float, default=1.75, help="Calibration weight against human false positives.")
    ap.add_argument("--max-bytes", type=int, default=380_000, help="Hard JSON size budget in bytes (< 400 KB).")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    eff_backend = "sklearn" if (args.backend == "sklearn" or (args.backend == "auto" and HAS_SKLEARN)) else "pure"
    if args.backend == "sklearn" and not HAS_SKLEARN:
        raise SystemExit("ERROR: --backend sklearn requested, but scikit-learn/scipy/numpy are not installed.")
    print(f"Trainer backend: {eff_backend} (sklearn_available={HAS_SKLEARN})")

    records: list[dict] = []
    with args.dataset.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            records.append(json.loads(line))

    train_recs, cal_recs, test_recs = stratified_split_records(records, seed=args.seed)
    print(f"Dataset splits: train={len(train_recs)}, cal={len(cal_recs)}, test={len(test_recs)}")

    # Compute stylometry standardization stats strictly on training split
    tr_styles = [extract_style_vector(r["text"]) for r in train_recs]
    style_means: list[float] = []
    style_stds: list[float] = []
    for si in range(len(STYLE_NAMES)):
        col = [row[si] for row in tr_styles]
        m, s = mean_std(col)
        style_means.append(m)
        style_stds.append(max(s, 1e-4))

    # Stage 1: Candidate discovery (domain-agnostic word 1-3-grams & char 3-5-grams)
    print("Stage 1: Extracting domain-agnostic candidate n-grams...")
    cand_w_idfs, cand_c_idfs = build_candidate_vocab(
        train_recs,
        min_df=args.min_df,
        max_df_ratio=0.90,
        min_domains=args.min_domains,
        max_word_candidates=max(args.max_word_features * 3, 2800),
        max_char_candidates=max(args.max_char_features * 3, 1000),
    )
    cand_w_list = sorted(cand_w_idfs.keys())
    cand_c_list = sorted(cand_c_idfs.keys())
    print(f"  Candidates: {len(cand_w_list)} word n-grams, {len(cand_c_list)} char n-grams")

    X_s1 = build_exact_rust_features(
        [r["text"] for r in train_recs],
        cand_w_list, cand_w_idfs, cand_c_list, cand_c_idfs,
        style_means, style_stds,
        word_train_scale=args.word_train_scale,
        char_train_scale=args.char_train_scale,
        style_train_scale=args.style_train_scale,
    )
    y_tr = [int(r["label"]) for r in train_recs]
    sw_tr = [
        1.45 if (int(r["label"]) == 0 and r.get("subgroup") == "human_non_native") else 1.0
        for r in train_recs
    ]
    n_s1 = len(cand_w_list) + len(cand_c_list) + len(STYLE_NAMES)
    coefs_s1, _ = fit_lr(X_s1, y_tr, n_s1, backend=eff_backend, C=args.C, sample_weights=sw_tr)

    # Select highest-signal word & char n-grams (balanced positive/negative signal)
    nw_cand = len(cand_w_list)
    nc_cand = len(cand_c_list)

    def select_balanced(names: list[str], weights: list[float], max_k: int) -> list[str]:
        pos = sorted(((w, n) for n, w in zip(names, weights) if w > 0.01), reverse=True)
        neg = sorted(((abs(w), n) for n, w in zip(names, weights) if w < -0.01), reverse=True)
        half = max_k // 2
        sel_pos = [n for _, n in pos[: int(max_k * 0.60)]]
        sel_neg = [n for _, n in neg[: max_k - len(sel_pos)]]
        if len(sel_pos) + len(sel_neg) < max_k:
            rem_pos = [n for _, n in pos[len(sel_pos) :]]
            rem_neg = [n for _, n in neg[len(sel_neg) :]]
            extra = (rem_pos if len(sel_pos) < half else rem_neg)[: max_k - len(sel_pos) - len(sel_neg)]
            return sel_pos + sel_neg + extra
        return sel_pos + sel_neg

    sel_w = select_balanced(cand_w_list, coefs_s1[:nw_cand], args.max_word_features)
    sel_c = select_balanced(cand_c_list, coefs_s1[nw_cand : nw_cand + nc_cand], args.max_char_features)

    # Stage 2 & 3: Exact-runtime refit + Platt calibration + < 400 KB budget enforcement
    print("Stage 2 & 3: Exact-runtime refit + Platt calibration...")
    while True:
        model = build_and_calibrate_model(
            train_recs,
            cal_recs,
            sel_w, cand_w_idfs,
            sel_c, cand_c_idfs,
            style_means, style_stds,
            backend=eff_backend,
            C=args.C,
            human_fp_weight=args.human_fp_weight,
            word_train_scale=args.word_train_scale,
            char_train_scale=args.char_train_scale,
            style_train_scale=args.style_train_scale,
        )
        payload = serialize_model_compact(model)
        byte_len = len(payload.encode("utf-8"))
        if byte_len <= args.max_bytes or (len(sel_w) <= 300 and len(sel_c) <= 150):
            break
        # Prune 15% smallest-magnitude features and refit cleanly
        print(f"  Size {byte_len} B exceeds budget {args.max_bytes} B -> pruning 15% lowest-signal n-grams...")
        w_ranked = sorted(model["wordNgrams"].items(), key=lambda kv: abs(kv[1]["weight"]), reverse=True)
        c_ranked = sorted(model["charNgrams"].items(), key=lambda kv: abs(kv[1]["weight"]), reverse=True)
        sel_w = [k for k, _ in w_ranked[: max(300, int(len(w_ranked) * 0.85))]]
        sel_c = [k for k, _ in c_ranked[: max(150, int(len(c_ranked) * 0.85))]]

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(payload, encoding="utf-8")

    # Stage 4: Comprehensive held-out validation metrics (exact Rust simulator)
    evaluate_model(test_recs, model, "Held-Out Test Split (All Unseen Subtopics + OOD)")
    ood_recs = [r for r in test_recs if r.get("ood")]
    if ood_recs:
        evaluate_model(ood_recs, model, "Handcrafted OOD Benchmark Suite (Zero Template Overlap)")

    # Print top positive/negative features & stylometry weights for auditability
    w_sorted = sorted(model["wordNgrams"].items(), key=lambda kv: kv[1]["weight"], reverse=True)
    c_sorted = sorted(model["charNgrams"].items(), key=lambda kv: kv[1]["weight"], reverse=True)
    print("\nTop 15 AI-positive word n-grams:")
    print("  " + ", ".join(f"{k} ({v['weight']:+.2f})" for k, v in w_sorted[:15]))
    print("Top 15 Human-leaning word n-grams:")
    print("  " + ", ".join(f"{k} ({v['weight']:+.2f})" for k, v in w_sorted[-15:]))
    print("Top 12 AI-positive char n-grams:")
    print("  " + ", ".join(f"{k!r} ({v['weight']:+.2f})" for k, v in c_sorted[:12]))
    print("Top 12 Human-leaning char n-grams:")
    print("  " + ", ".join(f"{k!r} ({v['weight']:+.2f})" for k, v in c_sorted[-12:]))
    print("\nCalibrated 16-dim stylometry weights:")
    for name in STYLE_NAMES:
        st = model["stylometry"][name]
        print(f"  {name:24s}: mean={st['mean']:8.4f}  std={st['std']:8.4f}  weight={st['weight']:+.4f}")

    elapsed = time.perf_counter() - t0
    print(
        f"\nWrote {args.out} ({byte_len:,} bytes = {byte_len / 1024:.1f} KB, "
        f"{len(model['wordNgrams'])} word n-grams, {len(model['charNgrams'])} char n-grams, "
        f"16 stylometry features) in {elapsed:.1f}s"
    )
    if byte_len >= 400_000:
        raise SystemExit(f"ERROR: Exported model size {byte_len} bytes exceeds 400 KB limit!")


if __name__ == "__main__":
    main()
