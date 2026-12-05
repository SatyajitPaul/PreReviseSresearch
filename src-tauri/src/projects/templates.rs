//! Built-in LaTeX project templates. All use BibTeX (Tectonic runs it automatically)
//! and `\bibliography{refs}`, which PreReviseResearch regenerates from your library.

pub struct Template {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub main: &'static str,
}

const ARTICLE: &str = r#"\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage[numbers]{natbib}
\usepackage{hyperref}

\title{%TITLE%}
\author{Your Name\\ Your Institution}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
Summarise the problem, your approach, and the main result in a few sentences.
\end{abstract}

\section{Introduction}\label{sec:intro}
Start writing here. Cite papers from your library with \verb|\cite{key}|;
type \verb|\cite{| to search it.

\section{Related Work}\label{sec:related}

\section{Method}\label{sec:method}

\section{Results}\label{sec:results}

\section{Conclusion}\label{sec:conclusion}

\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}
"#;

const IEEE: &str = r#"\documentclass[conference]{IEEEtran}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{cite}
\usepackage{hyperref}

\begin{document}

\title{%TITLE%}

\author{\IEEEauthorblockN{Your Name}
\IEEEauthorblockA{Department, University\\
City, Country\\
email@university.edu}}

\maketitle

\begin{abstract}
Abstract goes here.
\end{abstract}

\begin{IEEEkeywords}
keyword one, keyword two
\end{IEEEkeywords}

\section{Introduction}\label{sec:intro}

\section{Related Work}\label{sec:related}

\section{Proposed Method}\label{sec:method}

\section{Experiments}\label{sec:experiments}

\section{Conclusion}\label{sec:conclusion}

\bibliographystyle{IEEEtran}
\bibliography{refs}
\end{document}
"#;

const ACM: &str = r#"\documentclass[sigconf,review,anonymous]{acmart}
\settopmatter{printacmref=false}
\setcopyright{none}

\begin{document}

\title{%TITLE%}

\author{Your Name}
\affiliation{%
  \institution{Your University}
  \city{City}
  \country{Country}}
\email{email@university.edu}

\begin{abstract}
Abstract goes here.
\end{abstract}

\keywords{keyword one, keyword two}

\maketitle

\section{Introduction}\label{sec:intro}

\section{Related Work}\label{sec:related}

\section{Method}\label{sec:method}

\section{Evaluation}\label{sec:evaluation}

\section{Conclusion}\label{sec:conclusion}

\bibliographystyle{ACM-Reference-Format}
\bibliography{refs}
\end{document}
"#;

const LNCS: &str = r#"\documentclass[runningheads]{llncs}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{hyperref}

\begin{document}

\title{%TITLE%}
\author{Your Name\inst{1}}
\authorrunning{Y. Name}
\institute{Your University, City, Country\\
\email{email@university.edu}}

\maketitle

\begin{abstract}
Abstract goes here.
\keywords{keyword one \and keyword two}
\end{abstract}

\section{Introduction}\label{sec:intro}

\section{Related Work}\label{sec:related}

\section{Method}\label{sec:method}

\section{Experiments}\label{sec:experiments}

\section{Conclusion}\label{sec:conclusion}

\bibliographystyle{splncs04}
\bibliography{refs}
\end{document}
"#;

const ELSEVIER: &str = r#"\documentclass[preprint,12pt]{elsarticle}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{hyperref}

\journal{Journal Name}

\begin{document}

\begin{frontmatter}
\title{%TITLE%}

\author[inst1]{Your Name}
\affiliation[inst1]{organization={Your University},
            city={City},
            country={Country}}

\begin{abstract}
Abstract goes here.
\end{abstract}

\begin{keyword}
keyword one \sep keyword two
\end{keyword}
\end{frontmatter}

\section{Introduction}\label{sec:intro}

\section{Method}\label{sec:method}

\section{Results}\label{sec:results}

\section{Conclusion}\label{sec:conclusion}

\bibliographystyle{elsarticle-num}
\bibliography{refs}
\end{document}
"#;

const THESIS: &str = r#"\documentclass[12pt,a4paper,oneside]{report}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{setspace}
\usepackage[round]{natbib}
\usepackage{hyperref}
\onehalfspacing

\begin{document}

\chapter{%TITLE%}\label{ch:main}

\section{Introduction}\label{sec:intro}
Each thesis chapter can live in its own project and be merged later.

\section{Background}\label{sec:background}

\section{Contribution}\label{sec:contribution}

\section{Summary}\label{sec:summary}

\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}
"#;

pub const TEMPLATES: &[Template] = &[
    Template {
        id: "article",
        name: "Article",
        description: "Plain LaTeX article with natbib, 1-inch margins.",
        main: ARTICLE,
    },
    Template {
        id: "ieee",
        name: "IEEE Conference",
        description: "IEEEtran two-column conference format.",
        main: IEEE,
    },
    Template {
        id: "acm",
        name: "ACM (acmart)",
        description: "ACM sigconf, anonymous review mode.",
        main: ACM,
    },
    Template {
        id: "lncs",
        name: "Springer LNCS",
        description: "Lecture Notes in Computer Science (llncs).",
        main: LNCS,
    },
    Template {
        id: "elsevier",
        name: "Elsevier journal",
        description: "elsarticle preprint format.",
        main: ELSEVIER,
    },
    Template {
        id: "thesis",
        name: "Thesis chapter",
        description: "Report class, 1.5 spacing, author–year citations.",
        main: THESIS,
    },
];

pub fn find(id: &str) -> Option<&'static Template> {
    TEMPLATES.iter().find(|t| t.id == id)
}

/// Escape the user's title for insertion into LaTeX source.
pub fn render(template: &Template, title: &str) -> String {
    let safe: String = title
        .chars()
        .flat_map(|c| match c {
            '&' | '%' | '$' | '#' | '_' | '{' | '}' => vec!['\\', c],
            '\\' => "\\textbackslash{}".chars().collect(),
            _ => vec![c],
        })
        .collect();
    template.main.replace("%TITLE%", &safe)
}
