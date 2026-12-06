#!/usr/bin/env python3
"""Offline training script for PreReviseResearch's Hybrid AI Detector.

Trains an L2-regularized Logistic Regression over:
  - Sparse TF-IDF word 1-3-grams and character 3-5-grams
  - Standardized 16-dim stylometric feature vector (8 feature families)
and exports compact JSON weights compatible with `src-tauri/src/ai_detector/model.json`.

Usage:
  python scripts/ai_detector/train_model.py \
      --dataset data/academic_human_vs_ai.jsonl \
      --out src-tauri/src/ai_detector/model.json

Input JSONL format (one record per line):
  {"text": "...", "label": 0}   # 0 = human, 1 = AI-generated
"""

from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from scipy.sparse import hstack, csr_matrix
import numpy as np

FUNCTION_WORDS = {
    "the", "of", "and", "to", "in", "a", "is", "that", "for", "it", "as", "was", "with", "on",
    "by", "be", "are", "this", "from", "or", "an", "at", "which", "but", "not", "we", "can",
    "has", "have", "were", "their", "also", "these", "more", "such", "may", "however", "thus",
    "therefore", "moreover", "furthermore", "additionally", "consequently", "nonetheless",
    "notably", "while", "although", "whereas", "between", "through", "into", "over", "under",
    "within", "across", "both", "each", "other", "than", "only",
}
AI_DISCOURSE = {
    "furthermore", "moreover", "additionally", "consequently", "nonetheless",
    "notably", "overall", "ultimately", "crucially", "importantly", "significantly", "essentially",
}
STYLE_NAMES = [
    "sent_cv", "sent_tail_ratio", "sent_sweet_spot", "mattr_50", "hapax_ratio", "guiraud_r",
    "ai_discourse_rate", "func_word_entropy", "trigram_repeat_rate", "opener_repeat_rate",
    "triad_density", "para_len_cv", "para_sent_consistency", "punct_ai_ratio",
    "word_bigram_entropy", "char_trigram_entropy",
]
TRIAD_RE = re.compile(r"\b[a-z]{3,},\s+[a-z]{3,},?\s+and\s+[a-z]{3,}\b", re.I)


def tokenize(text: str) -> list[str]:
    return [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z'-]*", text)]


def split_sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [p for p in parts if len(tokenize(p)) >= 3]


def norm_entropy(counts: Counter) -> float:
    total = sum(counts.values())
    if total <= 1 or len(counts) <= 1:
        return 1.0
    h = -sum((c / total) * math.log(c / total) for c in counts.values() if c > 0)
    return min(1.0, max(0.0, h / math.log(len(counts))))


def extract_style_vector(text: str) -> list[float]:
    words = tokenize(text)
    n = max(1, len(words))
    sents = split_sentences(text)
    slens = [len(tokenize(s)) for s in sents] or [20]
    s_mean = float(np.mean(slens))
    s_std = float(np.std(slens))
    sent_cv = min(1.5, s_std / s_mean) if s_mean > 0 and len(slens) >= 2 else 0.44
    sent_tail = sum(1 for l in slens if l <= 9 or l >= 32) / len(slens)
    sent_sweet = sum(1 for l in slens if 16 <= l <= 26) / len(slens)

    freq = Counter(words)
    vocab = max(1, len(freq))
    hapax = sum(1 for c in freq.values() if c == 1) / vocab
    guiraud = vocab / math.sqrt(n)
    win = min(50, n)
    if n <= win:
        mattr = vocab / n
    else:
        stride = max(1, (n - win) // 200)
        vals = [len(set(words[i : i + win])) / win for i in range(0, n - win + 1, stride)]
        mattr = float(np.mean(vals))

    fcounts = Counter(w for w in words if w in FUNCTION_WORDS)
    ftotal = sum(fcounts.values())
    f_ent = -sum((c / ftotal) * math.log(c / ftotal) for c in fcounts.values()) if ftotal > 1 else 3.65
    ai_disc = sum(1 for w in words if w in AI_DISCOURSE) / n

    trigrams = Counter(tuple(words[i : i + 3]) for i in range(max(0, len(words) - 2)))
    tri_rep = sum(c - 1 for c in trigrams.values() if c >= 2) / max(1, len(words) - 2)
    openers = Counter(tokenize(s)[0] for s in sents if tokenize(s))
    op_rep = sum(c - 1 for c in openers.values() if c >= 2) / max(1, len(sents))
    triad = len(TRIAD_RE.findall(text)) / max(1, len(sents))

    paras = [p.strip() for p in text.split("\n\n") if len(tokenize(p)) >= 15]
    if len(paras) >= 3:
        plens = [len(tokenize(p)) for p in paras]
        para_len_cv = min(1.5, float(np.std(plens)) / max(1.0, float(np.mean(plens))))
        pmeans = [float(np.mean([len(tokenize(s)) for s in split_sentences(p)] or [20])) for p in paras]
        para_sc = min(1.5, float(np.std(pmeans)) / max(1.0, float(np.mean(pmeans))))
    else:
        para_len_cv, para_sc = 0.42, 0.22

    punct_ai = ((text.count(":") + text.count("—") + text.count("--")) - (text.count("(") + text.count(";"))) / n
    bg_ent = norm_entropy(Counter(tuple(words[i : i + 2]) for i in range(max(0, len(words) - 1))))
    lc = text.lower()[:6000]
    c3_ent = norm_entropy(Counter(lc[i : i + 3] for i in range(max(0, len(lc) - 2))))

    return [
        sent_cv, sent_tail, sent_sweet, mattr, hapax, guiraud,
        ai_disc, f_ent, tri_rep, op_rep, triad, para_len_cv, para_sc,
        punct_ai, bg_ent, c3_ent,
    ]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--max-word-features", type=int, default=1500)
    ap.add_argument("--max-char-features", type=int, default=1000)
    args = ap.parse_args()

    texts, labels = [], []
    with args.dataset.open("r", encoding="utf-8") as fh:
        for line in fh:
            row = json.loads(line)
            texts.append(row["text"])
            labels.append(int(row["label"]))

    X_tr, X_te, y_tr, y_te = train_test_split(texts, labels, test_size=0.2, stratify=labels, random_state=42)

    wvec = TfidfVectorizer(ngram_range=(1, 3), sublinear_tf=True, max_features=args.max_word_features)
    cvec = TfidfVectorizer(analyzer="char", ngram_range=(3, 5), sublinear_tf=True, max_features=args.max_char_features)
    scaler = StandardScaler()

    Xw_tr = wvec.fit_transform(X_tr)
    Xc_tr = cvec.fit_transform(X_tr)
    Xs_tr = scaler.fit_transform(np.array([extract_style_vector(t) for t in X_tr]))

    clf = LogisticRegression(C=1.0, max_iter=1000, class_weight="balanced")
    clf.fit(hstack([Xw_tr, Xc_tr, csr_matrix(Xs_tr)]), y_tr)

    Xw_te = wvec.transform(X_te)
    Xc_te = cvec.transform(X_te)
    Xs_te = scaler.transform(np.array([extract_style_vector(t) for t in X_te]))
    probs = clf.predict_proba(hstack([Xw_te, Xc_te, csr_matrix(Xs_te)]))[:, 1]
    print(classification_report(y_te, (probs >= 0.5).astype(int)))
    print(f"ROC-AUC: {roc_auc_score(y_te, probs):.4f}")

    coefs = clf.coef_[0]
    nw = len(wvec.vocabulary_)
    nc = len(cvec.vocabulary_)
    w_names = wvec.get_feature_names_out()
    c_names = cvec.get_feature_names_out()

    model = {
        "version": "hybrid-tfidf-stylometry-lr-v1-trained",
        "bias": round(float(clf.intercept_[0]), 5),
        "tfidfScale": 1.0,
        "driftWeight": 0.65,
        "wordNgrams": {
            w_names[i]: {"idf": round(float(wvec.idf_[i]), 4), "weight": round(float(coefs[i]), 5)}
            for i in range(nw)
            if abs(float(coefs[i])) >= 0.12
        },
        "charNgrams": {
            c_names[i]: {"idf": round(float(cvec.idf_[i]), 4), "weight": round(float(coefs[nw + i]), 5)}
            for i in range(nc)
            if abs(float(coefs[nw + i])) >= 0.12
        },
        "stylometry": {
            STYLE_NAMES[i]: {
                "mean": round(float(scaler.mean_[i]), 5),
                "std": round(float(scaler.scale_[i]), 5),
                "weight": round(float(coefs[nw + nc + i]), 5),
            }
            for i in range(len(STYLE_NAMES))
        },
    }
    args.out.write_text(json.dumps(model, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {args.out} ({len(model['wordNgrams'])} word n-grams, {len(model['charNgrams'])} char n-grams)")


if __name__ == "__main__":
    main()
