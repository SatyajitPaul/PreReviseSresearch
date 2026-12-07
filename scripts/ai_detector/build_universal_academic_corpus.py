#!/usr/bin/env python3
"""Deterministic, multi-discipline Universal Academic Corpus Generator for
PreReviseResearch's Hybrid AI Detector (v2).

Generates a balanced, leak-free JSONL dataset (defaulting to the OS temp directory
so large generated corpora are never committed into git) covering:

  Human academic prose (label = 0):
    - human_empirical        : concise CS/ML/engineering/quantitative papers
    - human_non_native       : authentic L2/non-native English academic prose
                               (prevents false positives on ESL researchers)
    - human_theoretical      : formal math, physics, and statistical derivations
    - human_clinical_bio     : biomedical, clinical trial, and experimental protocols
    - human_humanities       : archival history, philosophy, law, and social sciences
    - human_formal_native    : polished native academic prose using occasional formal
                               words naturally so isolated words never false-trigger

  LLM-generated / LLM-rewritten academic prose (label = 1):
    - ai_gpt4_academic       : GPT-4 / GPT-4o academic prose & excess vocabulary
    - ai_claude_academic     : Claude-style nuanced/em-dash/contrastive academic prose
    - ai_gemini_academic     : Gemini-style structured synthesis & framework prose
    - ai_llama_academic      : Open-weight (Llama/Mistral/Qwen) academic generations
    - ai_subtle_rewrite      : Lightly edited LLM rewrites avoiding obvious clichés
                               (including numbers/citations so metrics alone don't fool it)

Anti-leakage & Realism design:
  - All 8 academic disciplines appear equally in label 0 and label 1 using the
    EXACT same domain terminology pools (eliminating topic-word shortcuts).
  - The 80 distinct research subtopics are strictly partitioned across
    train (56), cal (8), and test (16) splits so held-out evaluation tests
    unseen research topics.
  - Realistic burstiness & paragraph-rhythm distributions: human documents mix
    short punchy sentences (4-9 words) with long technical clauses (32-48 words)
    and genuinely varied paragraph lengths; AI documents exhibit characteristic
    LLM sentence-length uniformity (16-26 word sweet spot) and even paragraphs.
  - A 24-document handcrafted out-of-distribution (OOD) benchmark suite is
    placed exclusively in the test split for honest generalization measurement.

Usage:
  python scripts/ai_detector/build_universal_academic_corpus.py \
      --out /tmp/universal_academic_corpus.jsonl --count 2400 --seed 202604
"""

from __future__ import annotations

import argparse
import json
import random
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Sequence


@dataclass(frozen=True)
class Subtopic:
    domain: str
    slug: str
    subject: str
    method: str
    dataset: str
    metric: str
    unit: str
    baseline: str
    confounder: str
    mechanism: str
    context: str


# 8 disciplines x 10 subtopics = 80 distinct research topics.
SUBTOPICS: list[Subtopic] = [
    # --- 1. CS / ML / Systems ---
    Subtopic("cs_ml", "moe_routing", "sparse mixture-of-experts language models", "auxiliary-free token routing", "WikiText-103 and C4 validation splits", "perplexity", "points", "dense transformer layers", "expert load collapse under small batches", "dynamic capacity allocation", "long-context autoregressive decoding"),
    Subtopic("cs_ml", "kv_quant", "key-value cache quantization", "per-channel asymmetric 4-bit packing", "LongBench retrieval tasks", "exact-match accuracy", "%", "FP16 cached attention", "outlier activation spikes in early layers", "group-wise dynamic scaling", "memory-bound multi-turn inference"),
    Subtopic("cs_ml", "consensus_bft", "asynchronous Byzantine fault-tolerant consensus", "pipelined DAG mempool ordering", "geo-distributed cloud clusters across five regions", "commit latency", "ms", "leader-based HotStuff replicas", "straggler tail stalls during view changes", "quorum certificate aggregation", "permissioned ledger replication"),
    Subtopic("cs_ml", "compiler_vec", "polyhedral loop auto-vectorization", "affine dependence graph tiling", "SPEC CPU 2017 floating-point kernels", "end-to-end throughput", "GFLOP/s", "LLVM default SLP passes", "aliased pointer assumptions in inner loops", "SIMD register pressure balancing", "embedded ARM Neon targets"),
    Subtopic("cs_ml", "gnn_oversmooth", "deep message-passing graph networks", "residual Dirichlet energy regularization", "OGBN-Arxiv and Cora citation graphs", "node classification F1", "%", "vanilla 8-layer GCN stacks", "feature over-smoothing across high-degree hubs", "edge-wise attention damping", "heterophilous social networks"),
    Subtopic("cs_ml", "robot_tactile", "visuotactile dexterous manipulation", "diffusion policy conditioning on gel-sight strain", "in-hand peg-insertion benchmarks", "task completion rate", "%", "RGB-only behavioral cloning", "contact slippage under glossy surface friction", "force-torque feedback fusion", "cluttered warehouse grasping"),
    Subtopic("cs_ml", "zk_prover", "zero-knowledge succinct proof generation", "GPU multi-scalar multiplication scheduling", "BN254 Groth16 arithmetic circuits", "proving wall-clock time", "s", "single-threaded CPU witness generators", "PCIe host-to-device transfer stalls", "bucketed Pippenger accumulation", "verifiable rollup state transitions"),
    Subtopic("cs_ml", "kernel_ebpf", "in-kernel eBPF packet filtering", "bounded static verifier loop unrolling", "100 Gbps synthetic DDoS traces", "packet drop latency", "us", "userspace DPDK polling loops", "L1 instruction cache thrashing under rule churn", "per-CPU ring buffer batching", "edge cloud ingress gateways"),
    Subtopic("cs_ml", "diff_privacy", "differentially private stochastic gradient descent", "adaptive per-sample clipping thresholds", "CIFAR-10 and MIMIC-III clinical notes", "privacy-utility trade-off AUC", "points", "fixed-norm DP-SGD schedules", "gradient bias on underrepresented classes", "Renyi accountant noise calibration", "federated hospital training"),
    Subtopic("cs_ml", "flash_sparse", "block-sparse attention CUDA kernels", "warp-specialized asynchronous tensor copies", "32k-token code completion benchmarks", "kernel execution time", "ms", "dense FlashAttention-2 baselines", "shared-memory bank conflicts on irregular masks", "tile-level sparsity bitmaps", "consumer workstation GPUs"),

    # --- 2. Biology / Medicine / Clinical ---
    Subtopic("bio_med", "sc_atac", "single-cell ATAC-seq chromatin accessibility", "latent topic peak co-accessibility modeling", "peripheral blood mononuclear cell atlases", "cell-type ARI", "units", "bulk DNase-seq peak calling", "ambient DNA contamination across droplet lanes", "enhancer-promoter linkage inference", "autoimmune flare progression"),
    Subtopic("bio_med", "crispr_base", "adenine base-editing guide efficiency", "chromatin-aware sequence transformer scoring", "primary human T-cell screening libraries", "editing precision", "%", "heuristic GC-content rule filters", "bystander deamination at adjacent adenines", "Cas9 PAM-proximal mismatch tolerance", "ex vivo hematopoietic gene therapy"),
    Subtopic("bio_med", "rct_sepsis", "early vasopressor titration in septic shock", "pragmatic multicenter stepped-wedge randomization", "1,420 ICU admissions across twelve hospitals", "28-day mortality hazard ratio", "HR", "liberal crystalloid fluid boluses", "protocol deviations during night-shift surges", "microcirculatory perfusion preservation", "acute kidney injury prevention"),
    Subtopic("bio_med", "protein_bind", "de novo miniprotein binder design", "backbone diffusion followed by inverse folding", "yeast surface display affinity assays", "dissociation constant Kd", "nM", "phage-display antibody panning", "aggregation at physiological salt concentrations", "hydrophobic interface packing", "respiratory viral neutralization"),
    Subtopic("bio_med", "neuro_fmri", "resting-state functional connectivity drift", "dynamic sliding-window parcellation", "UK Biobank 3T neuroimaging cohorts", "test-retest ICC", "units", "static whole-scan Pearson correlation", "head-motion micro-artifacts in older participants", "frontoparietal network switching", "preclinical cognitive decline"),
    Subtopic("bio_med", "tumor_ctdna", "circulating tumor DNA minimal residual disease", "duplex unique molecular identifier sequencing", "stage III colorectal resection cohorts", "recurrence sensitivity", "%", "serial CEA serum biomarkers", "clonal hematopoiesis false-positive variants", "fragment-length methylation enrichment", "adjuvant chemotherapy de-escalation"),
    Subtopic("bio_med", "microbiome_ibd", "gut microbiome short-chain fatty acid flux", "metagenomic strain-level pathway profiling", "longitudinal inflammatory bowel cohorts", "butyrate production fold-change", "x", "16S amplicon genus relative abundance", "unrecorded outpatient antibiotic courses", "cross-feeding syntrophic metabolism", "mucosal barrier homeostasis"),
    Subtopic("bio_med", "vaccine_tcell", "mucosal CD8+ tissue-resident T-cell durability", "spectral flow cytometry with peptide tetramers", "phase II intranasal booster volunteers", "antigen-specific frequency", "%", "intramuscular neutralizing IgG titers", "prior asymptomatic seasonal coronavirus exposure", "airway chemokine receptor homing", "sterilizing upper-tract immunity"),
    Subtopic("bio_med", "retinal_oct", "diabetic retinopathy optical coherence tomography", "multi-scale vascular segmentation networks", "retrospective multi-vendor clinic archives", "referable disease sensitivity", "%", "single-field fundus photograph grading", "media opacity and cataract image blur", "intraretinal fluid volume quantification", "primary-care screening triage"),
    Subtopic("bio_med", "cardiac_wear", "ambulatory atrial fibrillation burden estimation", "photoplethysmography pulse-interval Markov models", "14-day Holter-validated outpatient recordings", "episode positive predictive value", "%", "intermittent 30-second ECG spot checks", "wrist motion artifacts during brisk walking", "irregularity entropy thresholding", "cryptogenic stroke surveillance"),

    # --- 3. Physics / Materials / Chemistry ---
    Subtopic("phys_chem", "perovskite_stab", "halide perovskite tandem solar cells", "buried self-assembled monolayer passivation", "accelerated 85 C damp-heat aging chambers", "power conversion efficiency", "%", "untreated NiOx hole-transport interfaces", "ion migration along grain boundaries", "interfacial dipole band alignment", "utility-scale photovoltaic modules"),
    Subtopic("phys_chem", "moire_graph", "twisted bilayer graphene superlattices", "cryogenic scanning tunneling spectroscopy", "hexagonal boron nitride encapsulated devices", "correlated insulating gap", "meV", "untwisted Bernal bilayer controls", "spatial twist-angle disorder across micron patches", "flat-band Coulomb exchange enhancement", "unconventional superconductivity"),
    Subtopic("phys_chem", "solid_electrolyte", "garnet solid-state lithium electrolytes", "spark-plasma sintering with tantalum doping", "electrochemical impedance spectroscopy cells", "room-temperature ionic conductivity", "mS/cm", "conventional carbonate liquid electrolytes", "lithium dendrite propagation at void defects", "grain-boundary resistance suppression", "high-energy anode-free batteries"),
    Subtopic("phys_chem", "tokamak_elm", "edge-localized mode suppression in tokamaks", "resonant magnetic perturbation coil phasing", "DIII-D and ASDEX Upgrade discharge logs", "divertor peak heat flux", "MW/m2", "unmitigated H-mode reference shots", "core confinement degradation at high density", "pedestal pressure-gradient peeling", "burning-plasma reactor walls"),
    Subtopic("phys_chem", "co2_catalyst", "electrochemical CO2 reduction to ethylene", "oxide-derived copper facet reconstruction", "gas-diffusion flow-cell electrolyzers", "Faradaic efficiency", "%", "polycrystalline copper foil cathodes", "carbonate salt precipitation blocking gas pores", "C-C dimerization intermediate stabilization", "renewable chemical feedstock synthesis"),
    Subtopic("phys_chem", "ultrafast_spec", "femtosecond exciton dissociation dynamics", "two-dimensional electronic pump-probe spectroscopy", "non-fullerene organic acceptor thin films", "charge-transfer lifetime", "fs", "steady-state photoluminescence quenching", "coherent phonon oscillations overlapping bleach bands", "vibronic state delocalization", "low-loss organic photodetectors"),
    Subtopic("phys_chem", "exoplanet_atm", "sub-Neptune exoplanet transmission spectra", "Bayesian radiative-transfer atmospheric retrieval", "JWST NIRSpec transit observations", "methane mixing ratio", "dex", "featureless gray-cloud null models", "unocculted stellar starspot contamination", "photochemical haze condensation", "temperate volatile-rich worlds"),
    Subtopic("phys_chem", "mof_capture", "metal-organic framework direct air capture", "amine-appended diamine cooperative adsorption", "humid flue-gas breakthrough columns", "working CO2 capacity", "mmol/g", "aqueous monoethanolamine scrubbers", "oxidative amine degradation after thermal swings", "step-shaped chemisorption isotherms", "modular carbon removal plants"),
    Subtopic("phys_chem", "supercond_qubit", "transmon superconducting qubit coherence", "tantalum capacitor pad surface etching", "dilution refrigerator Ramsey echo sweeps", "energy relaxation time T1", "us", "niobium-on-silicon reference chips", "two-level-system dielectric loss at substrate edges", "participation ratio reduction", "fault-tolerant surface-code arrays"),
    Subtopic("phys_chem", "polymer_upcycle", "polyolefin catalytic hydrogenolysis", "platinum-on-strontium-titanate nanoparticle dispersion", "post-consumer high-density polyethylene melts", "liquid lubricant selectivity", "%", "thermal pyrolysis above 500 C", "coke deposition fouling active metal sites", "selective internal C-C bond scission", "circular plastics valorization"),

    # --- 4. Mathematics / Statistics / Optimization ---
    Subtopic("math_stat", "prox_split", "non-smooth composite convex optimization", "adaptive inertial Douglas-Rachford splitting", "LIBSVM and sparse tomography testbeds", "primal-dual optimality gap", "orders of magnitude", "fixed-step FISTA iterations", "unknown local Lipschitz constants near kinks", "Lyapunov energy descent bounds", "large-scale inverse imaging"),
    Subtopic("math_stat", "mcmc_mix", "high-dimensional Hamiltonian Monte Carlo", "Riemannian metric preconditioning with NUTS", "hierarchical Bayesian spatial posteriors", "effective sample size per second", "ESS/s", "random-walk Metropolis-Hastings chains", "funnel geometry causing divergent leapfrog steps", "symplectic volume preservation", "epidemiological parameter inference"),
    Subtopic("math_stat", "conformal_ts", "distribution-free conformal prediction", "exponentially weighted quantile tracking", "multi-horizon electricity demand series", "empirical coverage error", "%", "split conformal static intervals", "abrupt covariate regime shifts during holidays", "online pinball-loss feedback", "calibrated risk-aware forecasting"),
    Subtopic("math_stat", "fem_stokes", "incompressible Navier-Stokes finite elements", "divergence-free Scott-Vogelius mesh refinement", "3D lid-driven cavity benchmark meshes", "L2 velocity error", "norm units", "stabilized P1-P1 Galerkin discretizations", "pressure-robustness loss at high Reynolds numbers", "exact mass-conservation enforcement", "vascular hemodynamic simulation"),
    Subtopic("math_stat", "causal_iv", "weak-instrument causal treatment estimation", "jackknife Anderson-Rubin confidence sets", "simulated panel designs with heteroskedasticity", "nominal 95% coverage", "%", "two-stage least squares Wald intervals", "many-weak-instrument finite-sample bias", "cross-fitted nuisance orthogonalization", "observational policy evaluation"),
    Subtopic("math_stat", "spectral_sbm", "sparse stochastic block model recovery", "Bethe-Hessian spectral clustering", "synthetic degree-corrected community graphs", "normalized mutual information", "units", "standard graph Laplacian eigenvectors", "high-degree dangling trees distorting leading modes", "non-backtracking operator perturbation", "biological interaction networks"),
    Subtopic("math_stat", "ot_sinkhorn", "entropic regularized optimal transport", "accelerated Sinkhorn scaling with debiasing", "high-dimensional point-cloud registration suites", "Wasserstein-2 approximation error", "units", "unregularized network simplex solvers", "floating-point underflow at small epsilon values", "log-domain dual potential stabilization", "single-cell trajectory alignment"),
    Subtopic("math_stat", "bandit_nonstat", "non-stationary contextual multi-armed bandits", "sliding-window optimism with change detection", "synthetic drifting-reward click logs", "cumulative dynamic regret", "points", "stationary LinUCB policies", "delayed reward feedback masking drift points", "adaptive variance-weighted confidence ellipsoids", "sequential clinical dose allocation"),
    Subtopic("math_stat", "pde_pinns", "stiff reaction-diffusion PDE surrogates", "causal time-marching residual weighting", "Allen-Cahn and Burgers benchmark equations", "relative L2 solution error", "%", "uniformly sampled physics-informed nets", "spectral bias suppressing sharp shock fronts", "domain-decomposed collocation sampling", "real-time digital twin control"),
    Subtopic("math_stat", "surv_comp", "competing-risks survival calibration", "pseudo-observation gradient boosting", "right-censored registry follow-up cohorts", "integrated Brier score", "units", "cause-specific Cox proportional hazards", "informative censoring in late follow-up windows", "inverse-probability censoring weighting", "personalized oncology prognosis"),

    # --- 5. Economics / Finance / Policy ---
    Subtopic("econ_soc", "min_wage", "municipal minimum-wage spillover effects", "staggered Callaway-Sant'Anna difference-in-differences", "quarterly county-level QCEW payroll panels", "low-wage employment elasticity", "points", "two-way fixed-effects pooled regressions", "cross-border commuting across contiguous counties", "wage-compression pass-through", "regional labor market dynamics"),
    Subtopic("econ_soc", "muni_climate", "physical climate risk in municipal bond yields", "spatial regression discontinuity along floodplains", "secondary-market MSRB trade records", "option-adjusted spread", "bps", "state-level pooled credit-rating dummies", "unobserved local tax-base gentrification", "long-maturity default-risk repricing", "coastal infrastructure financing"),
    Subtopic("econ_soc", "cb_liquidity", "central bank repo facility transmission", "high-frequency event-study identification", "intraday Treasury bill and SOFR quotes", "money-market rate dispersion", "bps", "pre-facility quarterly reserve averages", "quarter-end dealer balance-sheet window dressing", "collateral-scarcity arbitrage", "short-term funding stability"),
    Subtopic("econ_soc", "trade_tariff", "intermediate-input tariff pass-through", "firm-product shift-share instrumental variables", "customs transaction manifests from 2015 to 2022", "domestic producer price index", "%", "aggregate industry-level import shares", "retaliatory export shocks hitting the same plants", "supply-chain input substitution", "manufacturing markups"),
    Subtopic("econ_soc", "housing_zoning", "upzoning transit-corridor housing supply", "synthetic control with parcel-level building permits", "metropolitan assessor rolls across eight cities", "multifamily permit growth", "%", "unmatched suburban census tract trends", "simultaneous construction-material inflation", "density-bonus land-value capture", "urban affordability policy"),
    Subtopic("econ_soc", "microcredit_sme", "digital merchant-credit repayment behavior", "randomized repayment-grace-period field trials", "6,800 small retail borrowers in East Africa", "90-day delinquency rate", "%", "rigid weekly installment contracts", "seasonal harvest demand fluctuations", "liquidity-buffer smoothing", "microenterprise working capital"),
    Subtopic("econ_soc", "auction_cloud", "multi-unit cloud compute spot auctions", "structural bidder-valuation deconvolution", "hourly spot-instance price histories", "allocative efficiency", "%", "posted-price on-demand reservation tiers", "correlated demand spikes during model releases", "truthful reserve-price optimization", "hyperscale datacenter scheduling"),
    Subtopic("econ_soc", "carbon_leak", "border carbon adjustment trade leakage", "multi-region computable general equilibrium", "GTAP bilateral steel and cement trade flows", "embodied emissions shift", "MtCO2", "unilateral domestic carbon pricing", "transshipment rerouting through third countries", "upstream industrial decarbonization", "international climate treaties"),
    Subtopic("econ_soc", "health_ins", "high-deductible insurance preventive care delay", "regression kink design around plan thresholds", "employer-sponsored administrative claims", "preventive screening uptake", "%", "low-deductible PPO employee cohorts", "endogenous plan switching during open enrollment", "salience of out-of-pocket cost sharing", "chronic disease spending"),
    Subtopic("econ_soc", "patent_thicket", "overlapping software patent thickets", "examiner-leniency instrumental estimation", "USPTO continuation filings and VC exits", "follow-on R&D citation rate", "%", "raw patent-count OLS correlations", "strategic defensive filing by large incumbents", "licensing holdup transaction costs", "startup commercialization"),

    # --- 6. Psychology / Cognitive Science / Education ---
    Subtopic("psych_edu", "wm_load", "working-memory gating under dual-task load", "hierarchical drift-diffusion response modeling", "186 young adults across four laboratory sessions", "drift-rate sensitivity", "units", "mean reaction-time ANOVA summaries", "speed-accuracy criterion shifts between blocks", "prefrontal interference filtering", "complex multitasking environments"),
    Subtopic("psych_edu", "spaced_ret", "adaptive spaced retrieval in STEM courses", "within-student randomized item scheduling", "introductory physics cohorts across three terms", "delayed 8-week retention", "%", "massed pre-exam review worksheets", "unmeasured self-study outside the platform", "desirable-difficulty memory consolidation", "undergraduate gateway instruction"),
    Subtopic("psych_edu", "eye_reading", "bilingual lexical ambiguity during reading", "linear mixed-effects eye-tracking fixation models", "Spanish-English heritage speakers reading narratives", "first-pass gaze duration", "ms", "monolingual frequency-matched norms", "cognate orthographic overlap across stimuli", "cross-language parallel activation", "naturalistic discourse comprehension"),
    Subtopic("psych_edu", "sleep_consol", "slow-wave sleep motor sequence consolidation", "closed-loop acoustic phase-locked stimulation", "overnight polysomnography crossover trials", "morning tapping speed gain", "%", "sham-stimulation control nights", "arousal micro-awakenings from loud clicks", "hippocampal-neocortical spindle coupling", "procedural skill acquisition"),
    Subtopic("psych_edu", "psychometric_inv", "cross-cultural measurement invariance of anxiety scales", "multi-group confirmatory factor alignment", "14,200 survey respondents across eleven countries", "scalar CFI decrement", "units", "pooled unweighted composite sum scores", "translation nuances in somatic distress items", "differential item functioning adjustment", "global mental-health surveillance"),
    Subtopic("psych_edu", "feedback_writing", "formative rubric feedback on essay revision", "cluster-randomized classroom intervention", "42 secondary humanities classrooms", "argument-coherence rubric score", "points", "summative letter-grade-only returns", "teacher-level grading leniency variance", "metacognitive self-regulation scaffolding", "adolescent disciplinary literacy"),
    Subtopic("psych_edu", "decision_frame", "intertemporal discounting under income volatility", "adaptive staircase choice elicitation", "longitudinal household budget panels", "monthly discount factor", "units", "static hypothetical lottery questionnaires", "present-bias conflation with liquidity constraints", "mental-accounting buffer erosion", "consumer financial resilience"),
    Subtopic("psych_edu", "joint_atten", "infant joint-attention lexical learning", "head-mounted mobile eye-tracking dyads", "74 caregiver-toddler play recordings", "novel-word mapping accuracy", "%", "stationary third-person video coding", "caregiver vocal salience confounding gaze", "contingent referential timing", "early vocabulary trajectories"),
    Subtopic("psych_edu", "metacog_calib", "confidence calibration in diagnostic reasoning", "meta-d-prime signal-detection estimation", "senior medical residents reviewing case vignettes", "metacognitive efficiency ratio", "units", "raw percent-correct self-estimates", "anchoring on initial referral notes", "premature-closure error monitoring", "clinical decision training"),
    Subtopic("psych_edu", "stress_cortisol", "acute social stress and probabilistic reversal", "salivary cortisol trajectory latent growth modeling", "Trier Social Stress Test experimental groups", "post-reversal win-stay rate", "%", "non-stressed control task performance", "diurnal baseline cortisol differences", "noradrenergic flexibility attenuation", "high-stakes decision making"),

    # --- 7. Environmental / Earth / Civil Engineering ---
    Subtopic("env_eng", "urban_heat", "urban canopy cooling from street-tree corridors", "mobile bicycle transect thermal mapping", "48 summer afternoons across four neighborhoods", "air-temperature reduction", "C", "coarse 1 km satellite land-surface pixels", "local traffic waste-heat plumes at intersections", "evapotranspirative shading fluxes", "heatwave adaptation planning"),
    Subtopic("env_eng", "grid_battery", "utility-scale battery dispatch under wind curtailment", "stochastic dual dynamic programming", "ERCOT hourly nodal price and wind traces", "curtailment reduction", "%", "deterministic day-ahead heuristic schedules", "forecast error spikes during frontal passages", "cycle-aging degradation pricing", "high-renewable grid balancing"),
    Subtopic("env_eng", "hydro_runoff", "snowmelt-dominated watershed flood forecasting", "physics-guided LSTM catchment emulation", "CAMELS-US gauge basins from 1985 to 2020", "Nash-Sutcliffe efficiency", "units", "conceptual Sacramento soil-moisture models", "rain-on-snow gauge undercatch in alpine basins", "subsurface baseflow memory", "reservoir spillway operations"),
    Subtopic("env_eng", "concrete_lc3", "limestone calcined clay low-carbon concrete", "accelerated chloride-migration durability testing", "marine-exposure mortar prism batches", "28-day compressive strength", "MPa", "ordinary Portland cement CEM I mixes", "superplasticizer dosage sensitivity to clay fineness", "pozzolanic pore-structure refinement", "coastal bridge substructures"),
    Subtopic("env_eng", "aerosol_cloud", "marine stratocumulus aerosol-cloud brightening", "large-eddy microphysical plume simulations", "Southeast Pacific ship-track satellite scenes", "cloud albedo susceptibility", "units", "bulk single-moment climate parameterizations", "entrainment drying offsetting droplet brightening", "drizzle-suppression liquid-water response", "regional radiative forcing"),
    Subtopic("env_eng", "soil_carbon", "regenerative cover-crop soil organic carbon", "paired chronosequence dry-combustion sampling", "120 commercial Midwest row-crop fields", "topsoil carbon accrual", "Mg C/ha/yr", "conventional fall-tillage control plots", "bulk-density compaction skewing fixed-depth cores", "root-exudate mineral association", "agricultural carbon verification"),
    Subtopic("env_eng", "bridge_shm", "ambient-vibration bridge scour monitoring", "operational modal analysis with Kalman filtering", "three-year accelerometer logs on river piers", "fundamental frequency shift", "Hz", "biennial visual underwater diver inspections", "thermal stiffness variation across seasons", "foundation boundary-condition softening", "aging transport infrastructure"),
    Subtopic("env_eng", "wildfire_smoke", "wildfire PM2.5 indoor infiltration exposure", "paired low-cost optical sensor calibration", "310 residential homes during western smoke events", "indoor-outdoor infiltration ratio", "units", "nearest EPA regulatory station interpolation", "cooking aerosol spikes during evening hours", "HVAC MERV-13 filtration decay", "community smoke-ready interventions"),
    Subtopic("env_eng", "desal_membrane", "reverse-osmosis brine scaling mitigation", "pulsed cross-flow electrodialysis pretreatment", "high-salinity brackish pilot skids", "specific energy consumption", "kWh/m3", "continuous antiscalant chemical dosing", "silica polymerization at high recovery ratios", "concentration-polarization disruption", "arid municipal water reuse"),
    Subtopic("env_eng", "coastal_marsh", "salt-marsh vertical accretion under sea-level rise", "surface elevation table and feldspar marker horizons", "22 estuarine transects over fifteen years", "net elevation gain", "mm/yr", "static bathtub inundation GIS projections", "shallow subsidence following drought salinity spikes", "mineral sediment trapping by cordgrass", "nature-based shoreline protection"),

    # --- 8. Humanities / History / Philosophy / Law ---
    Subtopic("humanities", "print_net", "early modern Antwerp vernacular book trade", "correspondence-network prosopography", "Plantin-Moretus account ledgers (1560-1595)", "reprint diffusion velocity", "editions/decade", "national bibliography title counts", "surviving-copy bias favoring bound folios", "cross-confessional credit syndicates", "European Republic of Letters"),
    Subtopic("humanities", "const_interp", "statutory textualism in administrative deference", "doctrinal coding of appellate majority opinions", "412 federal circuit decisions from 1994 to 2024", "agency-affirmance rate", "%", "ideological panel-composition proxies", "unpublished memorandum dispositions", "corpus-informed ordinary-meaning canons", "regulatory judicial review"),
    Subtopic("humanities", "epistemic_trust", "testimony and epistemic vigilance in scientific consensus", "formal Bayesian social-epistemology argumentation", "historical controversies in nineteenth-century geology", "belief-convergence robustness", "criteria", "individualistic Cartesian foundationalism", "asymmetric reputational incentives in journals", "calibrated division of cognitive labor", "public science communication"),
    Subtopic("humanities", "parish_demog", "pre-industrial rural marriage seasonality", "family reconstitution across linked registers", "eighteen English and Flemish parish archives", "first-birth interval", "months", "aggregate decennial hearth-tax summaries", "under-registration of neonatal deaths in winter", "harvest-wage household formation", "early modern agrarian demography"),
    Subtopic("humanities", "philology_ms", "medieval stemmatic manuscript transmission", "cladistic shared-innovation variant collation", "forty-six Latin and vernacular codices", "stemmatic parsimony consistency", "index", "traditional Lachmannian eclectic editions", "horizontal contamination across monastic scriptoria", "scribal eye-skip and marginal glosses", "textual criticism methodology"),
    Subtopic("humanities", "urban_zoning_hist", "postwar municipal renewal and civic memory", "oral-history triangulation with planning minutes", "municipal archives from three Rust Belt cities", "displacement narrative salience", "themes", "top-down federal highway masterplans", "retrospective nostalgia in survivor interviews", "neighborhood counter-public mobilization", "twentieth-century urban historiography"),
    Subtopic("humanities", "bioethics_consent", "broad consent in secondary biobank governance", "normative reflective-equilibrium analysis", "European and North American ethics guidelines", "autonomy-justification coherence", "criteria", "one-time clinical-trial disclosure forms", "asymmetric informational literacy among donors", "dynamic trustee accountability", "genomic data stewardship"),
    Subtopic("humanities", "roman_epig", "provincial Roman municipal benefaction", "spatial-epigraphic formulaic classification", "2,100 Latin dedicatory inscriptions from Baetica", "evergetism inscription density", "per civitas", "literary senatorial histories", "marble reuse destroying rural monumental bases", "civic status competition among local elites", "imperial Mediterranean integration"),
    Subtopic("humanities", "translation_mod", "modernist literary translation and rhythmic syntax", "parallel-corpus clause-structure comparison", "five English versions of interwar Central European prose", "clause-compression ratio", "units", "lexical equivalence dictionary audits", "publisher house-style copyediting interventions", "foreignizing cadence preservation", "comparative world literature"),
    Subtopic("humanities", "antitrust_hist", "railroad rebate regulation in the Gilded Age", "archival freight-tariff docket reconstruction", "Interstate Commerce Commission hearing transcripts", "rate-discrimination rulings", "cases/year", "textbook Progressive-Era syntheses", "missing private shipper correspondence", "common-carrier evidentiary standards", "American regulatory state formation"),
]


def split_for_index(idx_in_domain: int) -> str:
    if idx_in_domain <= 6:
        return "train"
    if idx_in_domain == 7:
        return "cal"
    return "test"


AUTHORS = [
    "Chen et al.", "Kowalski et al.", "Patel and Ruiz", "Okafor et al.",
    "Lindqvist et al.", "Alvarez et al.", "Takahashi et al.", "Bauer and Kim",
    "Haddad et al.", "Moreau et al.", "Singh et al.", "Rossi and Park",
    "Vargas et al.", "Meyer et al.", "Ibrahim et al.", "Novak and Cho",
    "Sato et al.", "Gomez and Wu", "De Vries et al.", "Mensah et al.",
]


def rc(rng: random.Random) -> str:
    return f"({rng.choice(AUTHORS)}, {rng.randint(2015, 2025)})"


def rsec(rng: random.Random) -> str:
    return rng.choice([
        f"(see Section {rng.randint(2, 5)})",
        f"(Section {rng.randint(2, 4)}.{rng.randint(1, 3)})",
        f"(Fig. {rng.randint(1, 5)})",
        f"(Table {rng.randint(1, 4)})",
        f"(Table {rng.randint(1, 3)}; Appendix {rng.choice(['A', 'B'])})",
        f"(cf. Fig. {rng.randint(1, 4)})",
        f"(Appendix {rng.choice(['A', 'B', 'C'])})",
        f"(Eq. {rng.randint(1, 9)})",
    ])


def rpval(rng: random.Random) -> str:
    return rng.choice(["p < 0.01", "p = 0.014", "p = 0.027", "p = 0.003", "p = 0.041", "p < 0.001"])


def make_vars(st: Subtopic, rng: random.Random) -> dict[str, str]:
    d1 = rng.uniform(0.8, 18.5)
    d2 = rng.uniform(0.2, 5.2)
    return {
        "subj": st.subject,
        "meth": st.method,
        "data": st.dataset,
        "metr": st.metric,
        "unit": st.unit,
        "base": st.baseline,
        "conf": st.confounder,
        "mech": st.mechanism,
        "ctx": st.context,
        "d1": f"{d1:.1f}",
        "d2": f"{d2:.2f}",
        "k": str(rng.choice([3, 4, 5, 6, 8, 10, 12, 14])),
        "n": str(rng.choice([48, 84, 120, 186, 256, 412, 640, 1200, 3200])),
        "bs": str(rng.choice([16, 32, 64, 128, 256, 512])),
        "lat": f"{rng.uniform(1.8, 42.5):.1f}",
        "pval": rpval(rng),
        "cite": rc(rng),
        "ref": rsec(rng),
        "tab": f"Table {rng.randint(1, 5)}",
        "fig": f"Fig. {rng.randint(1, 6)}",
        "sec": f"Section {rng.randint(2, 5)}",
        "app": f"Appendix {rng.choice(['A', 'B', 'C'])}",
        "ci_lo": f"{d1 * 0.65:.1f}",
        "ci_hi": f"{d1 * 1.35:.1f}",
    }


def fill(templates: Sequence[str], v: dict[str, str], rng: random.Random) -> str:
    return rng.choice(templates).format(**v)


# ---------------------------------------------------------------------------
# HUMAN ACADEMIC GENERATORS (label = 0)
# Realistic human burstiness (mix of short 4-9w + medium + long 32-45w),
# varied paragraph lengths (3-4 paras of noticeably different sizes, plus
# 2-para short docs matching AI length distribution).
# ---------------------------------------------------------------------------

def gen_human_empirical(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    s_open = [
        "We ran {k} ablations of {meth} on {data} {ref} and hit an odd snag: {metr} degraded by {d1} {unit} once {conf} appeared, even after matching all hyperparameters from {base} {cite}.",
        "When we tested {meth} across {n} held-out runs on {data} ({tab}), raw {metr} unexpectedly lagged behind {base} by {d2} {unit}, which prompted us to inspect {mech} step by step.",
        "Our first sweep on {subj} looked noisy ({metr} drifted by {d1} {unit} across {k} random seeds on {data}; see {fig}), so we paused to trace where {conf} enters the pipeline.",
    ]
    s_short = [
        "Why did that happen?",
        "That surprised us.",
        "The reason is simple.",
        "Look closely at {fig}.",
        "One detail mattered most.",
        "We checked the logs first.",
        "The short answer is no.",
    ]
    s_diag = [
        "In practice we chose a conservative cutoff of {bs}; however, we observed roughly comparable {metr} even when relaxing the threshold by half across {data} (e.g., {n} samples; {pval}).",
        "We tried two heuristic normalizers first, namely median-centering and clipped scaling; unfortunately, neither corrected {conf} without hurting {metr} on edge cases in {ctx}.",
        "Replacing {base} with {mech} recovered {d1} {unit} at a runtime overhead of {lat} ms per batch on a single workstation, albeit with slightly higher seed variance on short sequences.",
        "Inspecting the raw error traces ({tab}; {app}), we found that nearly two-thirds of the gap stemmed from {conf} rather than sample size or model depth.",
    ]
    s_ablation = [
        "{tab} lists all hyperparameters, runtime numbers ({lat} ms), and ablation rows across {data}; averaged over {k} seeds, {meth} beats {base} by {d1} {unit} (95% CI {ci_lo}-{ci_hi}; {pval}), whereas dropping {mech} erases almost all of the gain.",
        "Roughly speaking, keeping the baseline preprocessor barely moves the needle ({d2} {unit} difference, well inside noise), while tightening {mech} stabilizes {ctx} across every split in {data} {ref}.",
        "Contrary to earlier numbers reported in {cite}, adding extra capacity alone did not help once {conf} dominated; only explicit control over {mech} closed the gap.",
    ]
    s_short_para = [
        "Initialization order also mattered. Shuffling input batches before running {meth} cut variance on {metr} from {d1} to {d2} {unit} ({fig}).",
        "A quick sanity check ruled out data bugs: running {base} on cached inputs reproduced published numbers within {d2} {unit}.",
        "We release our code, random seeds, and raw benchmark logs in {app} ({n} runs total).",
    ]
    s_caveat = [
        "Two caveats remain. First, our experiments cover {data} only; whether the margin holds under heavier {conf} is still open. Second, latency lags behind {base} on tiny batches (e.g., size 8 vs. {bs}), so practitioners on tight budgets should profile locally.",
        "Unfortunately, {meth} is not free: memory climbs by {d2}x on long inputs, and tuning {mech} required {k} manual sweeps ({sec}). Still, every curve in {fig} reproduces cleanly from our scripts in {app}.",
    ]

    p_long = f"{fill(s_open, v, rng)} {fill(s_short, v, rng)} {fill(s_diag, v, rng)} {fill(s_ablation, v, rng)}"
    p_mid = f"{fill(s_diag, v, rng)} {fill(s_caveat, v, rng)}"
    p_tiny = fill(s_short_para, v, rng)

    n_paras = rng.choice([2, 3, 4])
    if n_paras == 2:
        return "\n\n".join([p_long, p_mid])
    if n_paras == 3:
        return "\n\n".join([p_long, p_tiny, p_mid])
    return "\n\n".join([p_long, p_tiny, p_mid, fill(s_short_para, v, rng)])


def gen_human_non_native(st: Subtopic, rng: random.Random) -> str:
    """Authentic L2/non-native English academic prose.

    Intentionally uses standard formal academic connectors learned by ESL
    authors (In this paper, Therefore, However, In addition, Moreover,
    Furthermore, On the other hand, In conclusion, First/Second/Finally) with
    concrete numbers, plain syntax, and NO LLM purple prose.
    """
    v = make_vars(st, rng)
    p_intro = [
        "In this paper, we study {subj} and propose a practical approach based on {meth}. Recently, {subj} has been widely studied in {ctx} {cite}. However, traditional methods such as {base} often suffer from {conf}, which limits {metr} in real measurements. Therefore, we introduce {mech} to solve this problem on {data}.",
        "In recent years, many researchers have focused on {subj} because it is important in {ctx} {cite}. Although {base} achieves acceptable results under clean conditions, its performance drops when {conf} occurs. In order to address this issue, we develop an improved {meth} method with {mech} and test it on {data} ({n} samples).",
        "How to improve {metr} for {subj} under {conf} is still a difficult problem. Previous works {cite} mainly rely on {base}, which requires manual tuning and shows unstable variance on {data}. In this study, we apply {meth} together with {mech} and compare the experimental results under {k} parameter settings.",
    ]
    p_method = [
        "Our procedure consists of three steps (see {sec}). First, we preprocess {data} to remove corrupted entries and normalize raw inputs. Second, we apply {meth} with {mech} under the same hardware budget as {base}. Finally, we evaluate {metr} over {k} cross-validation folds and calculate the average score and standard deviation ({d2} {unit}).",
        "To verify the effectiveness of our method, we divide {data} into training, validation, and testing parts ({n} cases in total). Based on preliminary tests in {tab}, we set the threshold to {bs}. In addition, all baseline models are run on identical splits so that the comparison is fair.",
    ]
    p_result = [
        "As shown in {tab}, the proposed method achieves better {metr} than {base} on {data}, obtaining a gain of {d1} {unit} ({pval}). Furthermore, we conduct ablation experiments by removing {mech} and observe that the score drops by {d2} {unit}. It can be seen from {fig} that the convergence curve becomes stable after {bs} iterations.",
        "The experimental results show that {meth} outperforms {base} by {d1} {unit} on average across {k} trials ({tab}). In addition, the variance decreases when {conf} is present. On the other hand, when the sample size is small, the improvement narrows to {d2} {unit}, which shows sensitivity to data scarcity.",
        "Compared with previous methods {cite}, our implementation improves {metr} by {d1} {unit} while keeping runtime around {lat} ms ({tab}). Moreover, stratified numbers in {sec} confirm that {mech} works consistently across subsets of {data}. Based on {fig}, controlling {conf} is the main reason for the observed gain.",
    ]
    p_concl = [
        "In conclusion, we presented an empirical evaluation of {meth} for {subj} on {data}. The results show that {mech} can effectively improve {metr} by {d1} {unit} over {base}. However, due to the limitation of dataset scale and severe {conf}, further tests on larger cohorts are still needed in our future work.",
        "To sum up, this work analyzes {subj} in {ctx} ({ref}). Although our method obtains consistent gains on {data}, it still has higher memory cost than {base} on small batches. Detailed tables are given in {app}.",
    ]

    n_paras = rng.choice([2, 3, 4])
    if n_paras == 2:
        return "\n\n".join([fill(p_intro, v, rng), fill(p_result, v, rng)])
    if n_paras == 3:
        return "\n\n".join([fill(p_intro, v, rng), fill(p_result, v, rng), fill(p_concl, v, rng)])
    return "\n\n".join([fill(p_intro, v, rng), fill(p_method, v, rng), fill(p_result, v, rng), fill(p_concl, v, rng)])


def gen_human_theoretical(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    v["eps"] = rng.choice(["O(1/sqrt(n))", "O(log(n)/n)", "0.05", "c / T"])
    p1 = (
        "We establish a non-asymptotic upper bound on {metr} for {meth} in {subj}. "
        "Without loss of generality, suppose the regularity condition in {sec} holds up to a universal "
        "constant; note that this excludes degenerate regimes induced by {conf}, where even {base} "
        "fails to converge {cite}. Under that hypothesis, excess error decays at rate {eps}."
    ).format(**v)
    p2 = (
        "Why does {mech} tighten the leading constant? Pass to the dual formulation ({ref}): whenever "
        "{conf} perturbs the spectrum, standard bounds for {base} lose a logarithmic factor, whereas "
        "our coupling preserves contraction across {ctx}. We defer the proof to {app}."
    ).format(**v)
    p3 = (
        "Remark. The condition is tight. One can construct a counterexample on {data} (Proposition {k}) "
        "in which dropping {mech} forces {metr} to diverge by at least {d1} {unit}."
    ).format(**v)
    p4 = (
        "Numerical checks on {data} ({fig}; {tab}) confirm the predicted slope {eps} across four "
        "orders of magnitude (residual variance {d2}), though finite-sample oscillations persist "
        "whenever {conf} dominates in {ctx}."
    ).format(**v)
    pool = [p1, p2, p3, p4]
    return "\n\n".join(rng.sample(pool, k=rng.choice([2, 3, 4])))


def gen_human_clinical_bio(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    n_excl = rng.randint(6, 34)
    v["n_tot"] = str(int(v["n"]) + n_excl)
    v["n_excl"] = str(n_excl)

    p1 = (
        "Between April 2021 and October 2024, we screened {n_tot} eligible cases from {data} for "
        "{subj}; {n_excl} were excluded due to missing baseline assays or withdrawal, leaving {n} "
        "evaluable records ({tab}). All primary endpoints ({metr}) were adjudicated blind to group "
        "assignment using {meth} {cite}."
    ).format(**v)
    p2 = (
        "In the primary analysis, {meth} differed significantly from {base} (mean shift {d1} {unit}; "
        "95% CI {ci_lo}-{ci_hi}; {pval}). Site-stratified sensitivity models returned concordant "
        "estimates, although dispersion widened in the subgroup exposed to {conf} ({fig}); adjusting "
        "for {mech} explained roughly one-third of the residual between-site variance."
    ).format(**v)
    p3 = (
        "Two caveats apply. Residual confounding cannot be ruled out in {ctx}, and attrition reached "
        "{d2}% by follow-up. Still, agreement with the external split supports {mech}."
    ).format(**v)
    p4 = (
        "Secondary endpoints showed no unexpected adverse events ({app}). Two technical replicates "
        "failed QC because of {conf} and were re-run from frozen aliquots; omitting them altered the "
        "estimate by less than {d2} {unit}."
    ).format(**v)
    return "\n\n".join(rng.sample([p1, p2, p3, p4], k=rng.choice([2, 3, 4])))


def gen_human_humanities(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    p1 = (
        "Scholars have long read {subj} through the lens of {base} {cite}. "
        "The surviving record in {data} complicates that view. "
        "When marginal annotations are cross-checked against {meth}, the presumed continuity breaks "
        "down; what looks tidy in printed digests turns out to be deeply contested on the ground."
    ).format(**v)
    p2 = (
        "To be sure, the archive is uneven. Because {conf} skews surviving sources toward wealthier "
        "actors, any measure of {metr} must be read skeptically ({sec}), yet even allowing for "
        "attrition, the shift tied to {mech} is too sharp to dismiss as preservation noise."
    ).format(**v)
    p3 = (
        "Consider a concrete case from {data}. Over three successive seasons, local actors quietly "
        "adapted {meth} without announcing any doctrinal break with {base}. Why? Institutional habits "
        "outlast formal decrees."
    ).format(**v)
    p4 = (
        "None of this implies older accounts were wholly wrong; rather, they mistook a local truce "
        "for a settled norm ({app})."
    ).format(**v)
    return "\n\n".join(rng.sample([p1, p2, p3, p4], k=rng.choice([2, 3, 4])))


def gen_human_formal_native(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    v["fw1"] = rng.choice(["comprehensive", "crucial", "robust", "notably", "framework", "significant"])
    v["fw2"] = rng.choice(["important", "essential", "effective", "landscape", "consistent", "valuable"])
    p1 = (
        "Disentangling {mech} from {conf} in {subj} proves harder than earlier {base} studies "
        "suggested {cite}. Here we apply {meth} across {data} ({n} records) and observe a {d1} "
        "{unit} shift in {metr} ({fig}; {pval})."
    ).format(**v)
    p2 = (
        "A {fw1} leave-one-site-out check confirms no single cluster drives the estimate. "
        "Dropping the largest {k} strata moves {metr} by less than {d2} {unit} ({tab}). "
        "Where does the remaining scatter originate? Chiefly from {conf} during peak {ctx}, as "
        "documented in {sec} and {app}."
    ).format(**v)
    p3 = (
        "Earlier surveys blurred measurement noise with structural change; our paired design "
        "separates them cleanly. Albeit modest in absolute size, this {fw2} gain over {base} holds "
        "across every specification we tested, and our open notebook reproduces all figures."
    ).format(**v)
    p4 = (
        "Whether {meth} transfers beyond {data} depends on tighter controls for {conf}. Until broader "
        "records exist, treat these numbers as a realistic lower bound."
    ).format(**v)
    return "\n\n".join(rng.sample([p1, p2, p3, p4], k=rng.choice([2, 3, 4])))


# ---------------------------------------------------------------------------
# AI / LLM GENERATORS (label = 1)
# Uniform 17-25 word sentences (classic LLM sweet spot), uniform paragraph
# lengths (low para_len_cv), elevated formal discourse transitions, triad
# lists, colon/em-dash rhythm, and rich excess LLM academic lexis.
# ---------------------------------------------------------------------------

TRIADS = [
    "accuracy, scalability, and interpretability",
    "robustness, efficiency, and generalizability",
    "precision, reliability, and reproducibility",
    "transparency, adaptability, and resilience",
    "coherence, stability, and consistency",
    "specificity, rigor, and clarity",
    "flexibility, validity, and efficiency",
    "quality, consistency, and usability",
]


def _maybe_inject_ai_citation_or_we(text: str, v: dict[str, str], rng: random.Random) -> str:
    """In ~35% of AI documents, naturally include realistic academic citations,
    figure/table references, or 'we' framing so the classifier never cheats by
    treating citations or first-person plural as automatically human."""
    if rng.random() > 0.35:
        return text
    paras = text.split("\n\n")
    idx = rng.randrange(len(paras))
    add_on = rng.choice([
        f" Consistent with prior investigations {v['cite']}, the comparative trends summarized in {v['tab']} reinforce these broader implications.",
        f" As illustrated in {v['fig']}, we observe parallel improvements across all benchmark configurations evaluated in this study.",
        f" Building on earlier findings {v['cite']}, we demonstrate in {v['sec']} that these patterns remain stable across evaluation splits.",
    ])
    paras[idx] = paras[idx] + add_on
    return "\n\n".join(paras)


def gen_ai_gpt4(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    v["tri1"] = rng.choice(TRIADS)
    v["tri2"] = rng.choice([t for t in TRIADS if t != v["tri1"]])

    p1 = " ".join([
        fill([
            "In the rapidly evolving landscape of {subj}, it is worth noting that {meth} plays a pivotal role across multifaceted settings.",
            "Within the ever-evolving realm of {subj}, {meth} plays a pivotal role across a myriad of multifaceted challenges in {ctx}.",
            "In the contemporary landscape of {subj}, it is important to note that {meth} holds immense promise across a broad spectrum of domains.",
        ], v, rng),
        fill([
            "Furthermore, these findings underscore the paramount importance of leveraging robust frameworks that seamlessly facilitate comprehensive analysis across {data}.",
            "Furthermore, recent developments underscore the crucial value of meticulous frameworks that seamlessly address {conf} throughout {data}.",
            "Moreover, systematic studies underscore the vital role of holistic methodologies that bolster {metr} beyond traditional {base} baselines.",
        ], v, rng),
        fill([
            "By meticulously integrating {mech}, researchers can effectively bridge the gap between legacy {base} methods and modern analytical demands.",
            "By strategically harnessing {mech}, scholars can seamlessly bridge the gap between conventional {base} pipelines and evolving operational needs.",
        ], v, rng),
    ])

    p2 = " ".join([
        fill([
            "Moreover, delving into the intricate tapestry of {subj} serves as a testament to transformative innovation in addressing {conf}.",
            "Additionally, delving deeper into the multifaceted intricacies of {subj} serves as a compelling testament to groundbreaking progress in {ctx}.",
            "Notably, elucidating the intricate dynamics of {subj} serves as a testament to how {mech} reshapes expectations around {metr}.",
        ], v, rng),
        fill([
            "Additionally, it is important to note that meticulous evaluation of {metr} fosters {tri1} throughout every stage of empirical inquiry.",
            "Crucially, this comprehensive approach not only elevates {metr} over {base} but also fosters {tri1} across diverse operating regimes.",
        ], v, rng),
        fill([
            "Consequently, this holistic methodology sheds light on nuanced interactions that were previously overlooked in the realm of {ctx}.",
            "Consequently, leveraging {mech} bolsters empirical rigor and illuminates pathways that remain indispensable for future endeavors.",
        ], v, rng),
    ])

    p3 = " ".join([
        fill([
            "Notably, the synergy between {meth} and {mech} encompasses a broad spectrum of conditions across {data}, delivering noteworthy improvements.",
            "Furthermore, the seamless synergy between {meth} and {mech} spearheads measurable advances in {metr} while mitigating {conf}.",
        ], v, rng),
        fill([
            "Ultimately, these results highlight the indispensable role of systematic validation — offering compelling evidence that paves the way for future endeavors.",
            "In summary, this comprehensive overview demonstrates that utilizing {meth} offers a promising avenue for advancing {tri2} across {subj}.",
        ], v, rng),
        fill([
            "Overall, while {conf} remains deeply rooted across {ctx}, this transformative paradigm paves the way for enduring scientific impact.",
            "Nonetheless, overcoming persistent obstacles related to {conf} remains paramount for unlocking the full potential of {meth} globally.",
        ], v, rng),
    ])

    paras = [p1, p2, p3]
    n_paras = rng.choice([2, 3])
    return _maybe_inject_ai_citation_or_we("\n\n".join(rng.sample(paras, k=n_paras)), v, rng)


def gen_ai_claude(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    v["tri1"] = rng.choice(TRIADS)
    v["tri2"] = rng.choice([t for t in TRIADS if t != v["tri1"]])

    p1 = " ".join([
        fill([
            "Recent inquiries into {subj} reveal a nuanced interplay between {mech} and {conf} — fundamentally reshaping how scholars interpret {metr}.",
            "Contemporary analyses of {subj} expose an intricate tension between {mech} and {conf} — quietly underpinning observed discrepancies in {metr}.",
        ], v, rng),
        fill([
            "Crucially, {meth} represents not merely an incremental refinement over {base}, but rather a substantive methodological shift in {ctx}.",
            "Importantly, adopting {meth} signals not merely a technical adjustment to {base}, but a broader reconceptualization of analytical rigor.",
        ], v, rng),
        fill([
            "When examined across {data}, this framing illuminates structural patterns that standard {base} diagnostics systematically obscure.",
            "Across {data}, this perspective illuminates coherent regularities that legacy {base} workflows routinely overlook in practice.",
        ], v, rng),
    ])

    p2 = " ".join([
        fill([
            "Importantly, the empirical record warrants careful consideration: while {base} falters under {conf}, {meth} maintains coherent behavior.",
            "Notably, these dynamics merit sustained scrutiny: specifically, {meth} sustains balanced performance even where {conf} destabilizes {base}.",
        ], v, rng),
        fill([
            "Notably, this resilience underpins measurable advances in {tri1} without sacrificing conceptual parsimony or analytical clarity.",
            "Crucially, pairing {mech} with disciplined validation strengthens {tri1} — confirming that precision need not compromise breadth.",
        ], v, rng),
        fill([
            "Taken together, these findings underscore a salient trade-off and foster a deeper understanding of how {ctx} operates.",
            "Collectively, these observations illuminate boundary conditions that raise important questions for subsequent scholarship in {subj}.",
        ], v, rng),
    ])

    p3 = " ".join([
        fill([
            "Furthermore, the divergence between {meth} and {base} becomes strikingly pronounced precisely where {ctx} imposes competing demands.",
            "Moreover, acknowledging the boundary conditions introduced by {conf} strengthens rather than diminishes the interpretive power of {meth}.",
        ], v, rng),
        fill([
            "Ultimately, this convergence of evidence points toward a disciplined synthesis: one uniting {mech} with sustained attention to {tri2}.",
            "Overall, the contribution of {meth} extends beyond isolated gains in {metr} — offering a coherent lens for {subj} broadly.",
        ], v, rng),
        fill([
            "In this light, integrating {mech} represents an inherently compelling foundation for advancing methodological rigor across {data}.",
            "Consequently, these insights warrant thoughtful adoption by researchers navigating the complex demands of {ctx}.",
        ], v, rng),
    ])

    return _maybe_inject_ai_citation_or_we("\n\n".join(rng.sample([p1, p2, p3], k=rng.choice([2, 3]))), v, rng)


def gen_ai_gemini(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    v["tri1"] = rng.choice(TRIADS)
    v["tri2"] = rng.choice([t for t in TRIADS if t != v["tri1"]])

    p1 = " ".join([
        fill([
            "Addressing the core challenges of {subj} requires a comprehensive framework capable of navigating {conf} across {ctx}.",
            "Advancing modern performance in {subj} demands a robust framework designed to manage {conf} reliably within {ctx}.",
        ], v, rng),
        fill([
            "By leveraging {meth}, this approach effectively addresses {base} limitations while ensuring both rigor and scalability across {data}.",
            "Utilizing {meth} enables researchers to overcome {base} bottlenecks, ensuring both empirical precision and adaptability across {data}.",
        ], v, rng),
        fill([
            "Specifically, integrating {mech} plays a vital role in optimizing {metr} across diverse operating conditions.",
            "In particular, incorporating {mech} plays a crucial role in strengthening {metr} relative to established {base} benchmarks.",
        ], v, rng),
    ])

    p2 = " ".join([
        fill([
            "Furthermore, systematic evaluation on {data} demonstrates significant improvements over {base} in terms of {tri1}.",
            "Furthermore, comparative benchmarks across {data} confirm substantial advantages over {base} with respect to {tri1}.",
        ], v, rng),
        fill([
            "Additionally, these findings provide valuable insights into how {mech} mitigates the adverse effects of {conf} during {ctx}.",
            "Additionally, key insights from this evaluation reveal how {mech} counteracts {conf} while preserving dependable {metr}.",
        ], v, rng),
        fill([
            "Consequently, the proposed methodology bridges the gap between theoretical soundness and scalable deployment in real-world workflows.",
            "Ultimately, this structured framework facilitates the seamless integration of domain knowledge while upholding {tri2}.",
        ], v, rng),
    ])

    p3 = " ".join([
        fill([
            "Moreover, these results highlight the potential of utilizing {meth} as a robust foundation for future advancements in {subj}.",
            "Overall, this study delivers a comprehensive overview of how {meth} enhances {subj} beyond traditional {base} baselines.",
        ], v, rng),
        fill([
            "In conclusion, prioritizing {mech} represents a critical step toward overcoming {conf} and paving the way for resilient solutions.",
            "Ultimately, building upon these key insights offers a scalable pathway for extending applicability across evolving datasets.",
        ], v, rng),
        fill([
            "Furthermore, sustained innovation in {mech} will streamline future deployments and maximize operational impact across {ctx}.",
            "Overall, uniting {meth} with targeted safeguards ensures enduring value for researchers addressing {subj}.",
        ], v, rng),
    ])

    return _maybe_inject_ai_citation_or_we("\n\n".join(rng.sample([p1, p2, p3], k=rng.choice([2, 3]))), v, rng)


def gen_ai_llama(st: Subtopic, rng: random.Random) -> str:
    v = make_vars(st, rng)
    v["tri1"] = rng.choice(TRIADS)

    p1 = " ".join([
        fill([
            "In recent years, significant advancements have been made in {subj}, attracting broad attention across a wide range of applications.",
            "The rapid growth of {subj} has sparked considerable interest across a wide range of domains within {ctx}.",
        ], v, rng),
        fill([
            "This study explores the effectiveness of {meth} in improving {metr} when evaluated rigorously on {data}.",
            "In this work, we explore how {meth} enhances {metr} across diverse operating conditions on {data}.",
        ], v, rng),
        fill([
            "It is important to note that {base} struggles with {conf}, which highlights the importance of more dependable frameworks.",
            "It is essential to recognize that traditional {base} systems face {conf}, underscoring the need for effective methodologies.",
        ], v, rng),
    ])

    p2 = " ".join([
        fill([
            "The proposed approach utilizes {mech} to address the primary limitations associated with {conf} across {ctx}.",
            "This approach leverages {mech} to mitigate the core bottlenecks caused by {conf} across {data}.",
        ], v, rng),
        fill([
            "The proposed framework demonstrates substantial improvements over {base} across multiple criteria, including {tri1}.",
            "This methodology achieves notable gains of {d1} {unit} over {base} while simultaneously strengthening {tri1}.",
        ], v, rng),
        fill([
            "Furthermore, the experimental analysis confirms that {meth} plays a critical role in maintaining stable {metr}.",
            "Moreover, the comparative evaluation confirms that {meth} plays an essential role in stabilizing {metr} reliably.",
        ], v, rng),
    ])

    p3 = " ".join([
        fill([
            "These findings contribute to the growing body of literature on {subj} and provide valuable guidance for {ctx}.",
            "Collectively, these results expand the growing body of research on {subj} while offering practical insights for {ctx}.",
        ], v, rng),
        fill([
            "Moreover, the outcomes highlight the need for carefully incorporating {mech} when designing workflows for {data}.",
            "Additionally, consistent gains over {base} emphasize the importance of {tri1} for achieving dependable outcomes.",
        ], v, rng),
        fill([
            "In summary, {meth} offers a promising direction for {subj}, and further research is needed across broader scenarios.",
            "Overall, this study demonstrates that {meth} effectively captures {subj} dynamics and warrants further investigation ahead.",
        ], v, rng),
    ])

    return _maybe_inject_ai_citation_or_we("\n\n".join(rng.sample([p1, p2, p3], k=rng.choice([2, 3]))), v, rng)


def gen_ai_subtle_rewrite(st: Subtopic, rng: random.Random) -> str:
    """Lightly edited modern LLM academic rewrite avoiding obvious clichés
    ('delve', 'tapestry', 'testament', 'realm', 'myriad') while retaining LLM
    structural & phrasal signatures: uniform 17-25w sentence rhythm, uniform
    paragraph lengths, elevated formal transitions, triad lists, colon/em-dash
    cadence, and subtle LLM phrasing."""
    v = make_vars(st, rng)
    v["tri1"] = rng.choice(TRIADS)
    v["tri2"] = rng.choice([t for t in TRIADS if t != v["tri1"]])

    p1 = " ".join([
        fill([
            "Evaluating {subj} across {data} underscores the importance of aligning {meth} with the practical demands of {ctx}.",
            "Investigating {subj} on {data} highlights the necessity of pairing {meth} with systematic safeguards tailored to {ctx}.",
        ], v, rng),
        fill([
            "Crucially, conventional {base} pipelines remain vulnerable to {conf} — a limitation that consistently constrains {metr}.",
            "Notably, standard {base} workflows remain susceptible to {conf} — an obstacle that repeatedly restricts {metr}.",
        ], v, rng),
        fill([
            "By incorporating {mech}, the present framework achieves meaningful gains ({d1} {unit}) in {tri1} cleanly.",
            "Through targeted integration of {mech}, this methodology yields consistent improvements in {tri1} with minimal overhead.",
        ], v, rng),
    ])

    p2 = " ".join([
        fill([
            "Furthermore, comparative analysis indicates that {meth} not only outperforms {base} on benchmarks but also stays stable.",
            "Moreover, empirical comparisons reveal that {meth} not only surpasses {base} on core metrics but also preserves stability.",
        ], v, rng),
        fill([
            "Notably, these outcomes align closely with expectations: specifically, controlling {conf} curtails bias while preserving {metr}.",
            "Importantly, these trends reflect a clear mechanism: specifically, regulating {conf} reduces variance while strengthening {metr}.",
        ], v, rng),
        fill([
            "Consequently, the resulting workflow serves as a dependable foundation for researchers examining {subj} under realistic constraints.",
            "Ultimately, this calibrated design sheds light on practical trade-offs and supports rigorous evaluation across {ctx}.",
        ], v, rng),
    ])

    p3 = " ".join([
        fill([
            "Additionally, examining performance across distinct subsets of {data} sheds light on when {mech} yields optimal returns.",
            "Collectively, these findings highlight the value of embedding {mech} into routine workflows — enhancing analytical clarity.",
        ], v, rng),
        fill([
            "Nonetheless, generalizing beyond {data} requires sustained attention to {tri2} as well as disciplined monitoring of {conf}.",
            "Overall, addressing {conf} remains a critical challenge that warrants further investigation across broader longitudinal benchmarks.",
        ], v, rng),
        fill([
            "Overall, these insights foster a clearer understanding of how {meth} advances standards beyond traditional {base} practices.",
            "Taken together, the evidence reinforces the practical significance of {mech} for achieving reliable outcomes in {ctx}.",
        ], v, rng),
    ])

    return _maybe_inject_ai_citation_or_we("\n\n".join(rng.sample([p1, p2, p3], k=rng.choice([2, 3]))), v, rng)


# ---------------------------------------------------------------------------
# Handcrafted Out-Of-Distribution (OOD) Test Benchmark Suite (24 documents)
# ---------------------------------------------------------------------------

OOD_BENCHMARKS: list[dict] = [
    # 1. Human Native — CS/Systems
    {
        "label": 0, "domain": "cs_ml", "subgroup": "human_empirical",
        "text": (
            "We profiled three lock-free ring buffers under 64-thread contention on an AMD EPYC 7763 "
            "socket (see Table 2) and noticed something odd: padding each head pointer to 64 bytes "
            "barely helped. Why? Modern spatial prefetchers pull adjacent 64-byte cache lines in pairs, "
            "so false sharing persisted until we bumped alignment to 128 bytes.\n\n"
            "With 128-byte padding, p99 enqueue latency dropped from 4.8 us to 1.1 us at 80% load "
            "(Fig. 3; n = 10 trials). Unfortunately, doubling slot stride inflated L2 cache misses on "
            "small queues (< 512 entries), costing roughly 6% throughput in single-producer mode. "
            "We kept the 128-byte layout as the default and document the compile-time flag in Appendix B."
        ),
    },
    # 2. Human Native — Biology/Clinical
    {
        "label": 0, "domain": "bio_med", "subgroup": "human_clinical_bio",
        "text": (
            "Of 312 consecutive outpatients enrolled between January 2022 and June 2024, 19 withdrew "
            "prior to the 6-month biopsy and 11 had insufficient tissue for RNA extraction, leaving "
            "282 paired samples (median age 58 years, IQR 49-67; 54% female). All slides were scored "
            "independently by two gastrointestinal pathologists blinded to treatment allocation.\n\n"
            "Mucosal healing occurred in 41.8% of the tapered-steroid arm versus 28.4% of standard care "
            "(risk difference 13.4 percentage points; 95% CI 2.3-24.5; p = 0.019). Subgroup effects "
            "were weaker among active smokers, though the interaction test did not reach significance "
            "(p = 0.27). Because endoscopic scheduling varied slightly across clinics, subtle timing "
            "confounding cannot be excluded."
        ),
    },
    # 3. Human Native — Physics/Materials
    {
        "label": 0, "domain": "phys_chem", "subgroup": "human_theoretical",
        "text": (
            "Magnetotransport measurements on cleaved Bi2Se3 flakes at 1.8 K show weak anti-localization "
            "cusps that collapse unexpectedly above B = 0.4 T (Fig. 1c). Standard Hikami-Larkin-Nagaoka "
            "fits return an unphysical prefactor alpha = -0.18 unless bulk shunting is subtracted first; "
            "once we account for the parallel trivial subband via Hall curvature, alpha settles near -0.51 "
            "across all six Hall bars.\n\n"
            "One caveat remains. Samples exposed to air for more than 40 minutes before PMMA spin-coating "
            "exhibited a 25% drift in carrier density (see Appendix Table S1), presumably from surface "
            "water adsorption. We therefore restrict the scaling analysis in Section 4 to glovebox-capped "
            "devices."
        ),
    },
    # 4. Human Native — Economics/Policy
    {
        "label": 0, "domain": "econ_soc", "subgroup": "human_empirical",
        "text": (
            "Did congestion pricing in Stockholm actually shrink downtown retail foot traffic, or did "
            "shoppers simply shift trips to weekends? Using card-terminal transaction counts from 1,140 "
            "merchants inside and just outside the cordon (2005-2008), we find no statistically detectable "
            "drop in total weekly revenue (-0.4%, SE 1.1%; Table 3). Weekday rush-hour receipts fell by "
            "4.2%, whereas Saturday sales rose almost one-for-one.\n\n"
            "Pre-trend coefficients for the four quarters preceding the trial hover near zero (Fig. 2). "
            "Still, small cash-only kiosks are absent from our payment processor panel, so we cannot rule "
            "out localized losses among informal vendors near major toll gantries."
        ),
    },
    # 5. Human Native — Humanities/History
    {
        "label": 0, "domain": "humanities", "subgroup": "human_humanities",
        "text": (
            "Standard histories of the Venetian printing industry treat the 1549 index of prohibited books "
            "as an abrupt watershed. The customs ledgers tell a messier story. Between 1550 and 1562, "
            "fewer than a dozen confiscations appear in the surviving guild registers, and several of the "
            "named printers continued shipping octavo reprints across the Po valley within months (Archivio "
            "di Stato, Senato Terra, reg. 39).\n\n"
            "To be sure, silence in an enforcement docket never proves indifference; informal warnings "
            "left no paper trail. Yet the persistence of cross-border credit accounts suggests that "
            "commercial calculation, rather than strict ideological policing, governed day-to-day practice."
        ),
    },
    # 6. Human Native — Formal/Polished
    {
        "label": 0, "domain": "env_eng", "subgroup": "human_formal_native",
        "text": (
            "Estimating permafrost thaw emissions at pan-Arctic scale remains stubbornly uncertain "
            "(Schuur et al., 2022). Here we assemble a comprehensive compilation of 94 eddy-covariance "
            "towers spanning 2004-2023 and re-process winter methane fluxes with uniform gap-filling "
            "(see Section 2; Appendix A). Non-growing-season emissions account for 31% of the annual "
            "total — roughly double the share assumed in earlier Earth-system land models.\n\n"
            "One crucial bias jumped out during site audits: closed-path analyzers systematically "
            "outperformed open-path instruments during freezing fog (mean discrepancy 0.42 g C/m2/month; "
            "p = 0.008). Excluding winter-frosted sensor hours narrows inter-site spread by 19%, though "
            "high-latitude Siberian peatlands remain sparsely sampled."
        ),
    },
    # 7. Human Non-Native — CS/ML L2
    {
        "label": 0, "domain": "cs_ml", "subgroup": "human_non_native",
        "text": (
            "In this paper, we propose a lightweight pruning strategy for convolutional neural networks "
            "deployed on mobile processors. Recently, deep models have achieved high accuracy on image "
            "recognition tasks, but their large parameter size causes high latency on edge devices. "
            "Therefore, how to reduce model size without severe accuracy drop is still an important "
            "problem.\n\n"
            "As shown in Table 1, we evaluate our method on CIFAR-100 and ImageNet subsets with three "
            "different pruning ratios. Compared with L1-norm filter pruning, our method improves top-1 "
            "accuracy by 1.8% while reducing FLOPs by 42%. Moreover, we measure real inference time on "
            "a Snapdragon 888 phone and find that latency decreases from 31.4 ms to 19.2 ms. In conclusion, "
            "the experimental results show that channel sensitivity estimation can effectively compress "
            "vision backbones."
        ),
    },
    # 8. Human Non-Native — Materials/Chem L2
    {
        "label": 0, "domain": "phys_chem", "subgroup": "human_non_native",
        "text": (
            "Sodium-ion batteries have attracted wide interest for stationary energy storage due to the "
            "low cost and high abundance of sodium resources. However, hard carbon anodes suffer from "
            "low initial Coulombic efficiency and slow rate capability at low temperature. In order to "
            "address this issue, we prepared nitrogen-doped porous carbon derived from biomass waste at "
            "different carbonization temperatures (900 C, 1100 C, and 1300 C).\n\n"
            "According to the XRD and Raman spectra in Fig. 2, the sample treated at 1100 C exhibits an "
            "enlarged interlayer spacing of 0.382 nm and moderate defect density. In addition, the "
            "electrochemical tests demonstrate a reversible capacity of 312 mAh/g at 0.1 A/g and 88.5% "
            "retention after 500 cycles. On the other hand, further increasing the temperature to 1300 C "
            "reduces active sites and lowers the capacity. Thus, optimizing the annealing temperature is "
            "necessary to obtain balanced performance."
        ),
    },
    # 9. Human Non-Native — Clinical/Epidemiology L2
    {
        "label": 0, "domain": "bio_med", "subgroup": "human_non_native",
        "text": (
            "Early detection of gestational diabetes is important for reducing maternal and neonatal "
            "complications. In this study, we retrospectively analyzed electronic medical records from "
            "1,850 pregnant women who visited our hospital between 2019 and 2023. First, we excluded "
            "patients with pre-existing diabetes or incomplete first-trimester laboratory tests. Second, "
            "we trained logistic regression and random forest models using routine clinical variables such "
            "as maternal age, BMI, fasting glucose, and triglyceride levels.\n\n"
            "The experimental results show that fasting glucose and pre-pregnancy BMI are the strongest "
            "predictors (AUC = 0.79 on the external test cohort). Furthermore, the calibration curve in "
            "Fig. 3 indicates good agreement between predicted probability and observed incidence. "
            "However, because all participants were recruited from a single urban center, multi-center "
            "validation is still needed in future work."
        ),
    },
    # 10. Human Non-Native — Economics/Finance L2
    {
        "label": 0, "domain": "econ_soc", "subgroup": "human_non_native",
        "text": (
            "Green bond issuance has grown rapidly in emerging markets over the past decade. This paper "
            "examines whether issuing green bonds lowers the financing cost of listed manufacturing firms "
            "in China from 2016 to 2022. Based on matched firm-year panel data, we compare green bond "
            "issuers with conventional bond issuers that have similar asset size, leverage ratio, and "
            "credit rating.\n\n"
            "As shown in Table 4, green bond issuance is associated with an average yield spread reduction "
            "of 14.6 basis points, which is statistically significant at the 5% level. Furthermore, this "
            "effect is more pronounced for private enterprises than for state-owned enterprises. In "
            "addition, we conduct robustness checks using propensity score matching and alternative fixed "
            "effects, and the main conclusion remains unchanged."
        ),
    },
    # 11. Human Non-Native — Civil/Environmental Engineering L2
    {
        "label": 0, "domain": "env_eng", "subgroup": "human_non_native",
        "text": (
            "Recycled concrete aggregate is widely considered an economical substitute for natural gravel "
            "in pavement base layers. However, residual adhered mortar increases water absorption and "
            "weakens the interfacial transition zone. In this work, we investigate the influence of "
            "carbonation pre-treatment on the mechanical properties of recycled aggregate concrete under "
            "freeze-thaw cycles.\n\n"
            "Experimental tests were carried out on 36 cubic specimens cured for 28 days (see Table 2). "
            "After 100 freeze-thaw cycles, the mass loss of carbonated specimens is 1.4%, whereas the "
            "untreated control group reaches 3.9%. Moreover, scanning electron micrographs confirm that "
            "calcium carbonate crystals fill micro-cracks near the old mortar surface. Therefore, "
            "accelerated carbonation is an effective treatment for cold-region pavement mixtures."
        ),
    },
    # 12. Human Non-Native — Psychology/Education L2
    {
        "label": 0, "domain": "psych_edu", "subgroup": "human_non_native",
        "text": (
            "Foreign language listening anxiety often affects university students during academic lectures. "
            "In this study, we surveyed 246 undergraduate engineering students in Japan and collected "
            "their scores on a standardized listening comprehension test. First, we checked internal "
            "reliability of the questionnaire using Cronbach alpha (0.86). Second, we ran hierarchical "
            "regression to examine whether note-taking strategy moderates the relationship between "
            "anxiety and listening score.\n\n"
            "The results indicate a negative correlation between listening anxiety and comprehension "
            "performance (r = -0.34, p < 0.01). In addition, students who used structured outline notes "
            "scored 6.2 points higher than those who copied verbatim phrases. Nevertheless, because our "
            "data are cross-sectional, longitudinal classroom trials are required to confirm causality."
        ),
    },
    # 13. AI GPT-4 — Oncology
    {
        "label": 1, "domain": "bio_med", "subgroup": "ai_gpt4_academic",
        "text": (
            "In the rapidly evolving landscape of precision oncology, it is worth noting that liquid "
            "biopsy technologies play a pivotal role across a myriad of multifaceted clinical workflows. "
            "Furthermore, recent advances underscore the paramount importance of leveraging robust "
            "computational frameworks that seamlessly facilitate comprehensive biomarker discovery. "
            "By meticulously integrating genomic and proteomic signals, clinicians can bridge the gap "
            "between early detection and personalized intervention.\n\n"
            "Moreover, delving into the intricate tapestry of tumor heterogeneity serves as a testament "
            "to transformative innovation in translational medicine. Additionally, it is important to "
            "note that rigorous validation fosters accuracy, reproducibility, and clinical utility across "
            "diverse patient populations. In summary, this holistic paradigm sheds light on critical "
            "mechanisms and paves the way for future endeavors in cancer care."
        ),
    },
    # 14. AI GPT-4o — Physics/Quantum
    {
        "label": 1, "domain": "phys_chem", "subgroup": "ai_gpt4_academic",
        "text": (
            "In the ever-evolving realm of quantum information science, fault-tolerant error correction "
            "stands as a cornerstone for unlocking transformative computational capabilities. Furthermore, "
            "recent experimental breakthroughs underscore the vital role of leveraging modular qubit "
            "architectures that seamlessly balance coherence, connectivity, and scalability. It is worth "
            "noting that meticulous control over environmental decoherence remains paramount for bridging "
            "the gap between noisy prototypes and practical quantum advantage.\n\n"
            "Moreover, delving into the multifaceted dynamics of topological stabilizer codes sheds "
            "light on nuanced trade-offs across hardware platforms. Additionally, this holistic synthesis "
            "serves as a testament to interdisciplinary collaboration — bolstering empirical rigor while "
            "paving the way for groundbreaking milestones in scalable quantum computing."
        ),
    },
    # 15. AI Claude — Economics/CBDC
    {
        "label": 1, "domain": "econ_soc", "subgroup": "ai_claude_academic",
        "text": (
            "Contemporary debates surrounding central bank digital currencies reveal a nuanced interplay "
            "between monetary sovereignty and financial intermediation — a tension that fundamentally "
            "reshapes how economists evaluate payment infrastructure. Crucially, retail digital settlement "
            "represents not merely a technological upgrade over existing clearing rails, but rather a "
            "structural reallocation of balance-sheet risk across commercial banking systems.\n\n"
            "Importantly, these dynamics warrant careful consideration: while instant settlement enhances "
            "transparency, efficiency, and financial inclusion, it simultaneously introduces deposit-flight "
            "vulnerabilities during periods of systemic stress. Taken together, these findings underscore "
            "a particularly salient policy trade-off and foster a deeper understanding of institutional "
            "design — raising important questions for regulatory frameworks worldwide."
        ),
    },
    # 16. AI Claude — Neuroscience
    {
        "label": 1, "domain": "bio_med", "subgroup": "ai_claude_academic",
        "text": (
            "Investigating hippocampal replay during quiet wakefulness illuminates a striking interplay "
            "between memory consolidation and prospective planning — a dual functionality that challenges "
            "static models of neural encoding. Crucially, sharp-wave ripple sequences reflect not merely "
            "passive recapitulation of prior trajectories, but rather a flexible generative rehearsal "
            "supporting adaptive decision making under uncertainty.\n\n"
            "Notably, this mechanistic flexibility warrants careful scrutiny: specifically, neuromodulatory "
            "shifts appear to arbitrate between fidelity, generalization, and metabolic economy across "
            "behavioral states. Collectively, these observations underscore a broader conceptual shift — "
            "one that unites systems neuroscience with computational theories of structured inference."
        ),
    },
    # 17. AI Gemini — Environmental Engineering
    {
        "label": 1, "domain": "env_eng", "subgroup": "ai_gemini_academic",
        "text": (
            "Addressing the mounting challenges of urban water resilience requires a comprehensive "
            "framework capable of integrating hydrological modeling with adaptive infrastructure planning. "
            "By leveraging real-time sensor networks, municipal planners can effectively address stormwater "
            "overflows while ensuring both environmental sustainability and economic viability. Specifically, "
            "distributed green infrastructure plays a vital role in enhancing runoff retention across "
            "densely populated watersheds.\n\n"
            "Furthermore, comparative evaluations demonstrate significant improvements over conventional "
            "drainage systems in terms of scalability, reliability, and cost-effectiveness. Additionally, "
            "these findings provide valuable insights into how nature-based solutions mitigate extreme "
            "precipitation risks. Overall, this robust methodology bridges the gap between climate "
            "projections and actionable policy, paving the way for resilient urban development."
        ),
    },
    # 18. AI Gemini — Materials Science
    {
        "label": 1, "domain": "phys_chem", "subgroup": "ai_gemini_academic",
        "text": (
            "Accelerating the discovery of next-generation solid-state electrolytes requires a robust "
            "framework uniting high-throughput density functional calculations with machine-learned "
            "interatomic potentials. By leveraging active learning workflows, materials scientists can "
            "effectively address the vast compositional space while ensuring both predictive accuracy "
            "and computational efficiency across candidate crystal structures.\n\n"
            "Moreover, systematic screening provides key insights into how lattice polarizability governs "
            "lithium-ion diffusivity, stability, and interfacial compatibility. Consequently, this "
            "comprehensive methodology facilitates the seamless translation of theoretical predictions "
            "into synthesizable battery materials — representing a critical step toward safer energy storage."
        ),
    },
    # 19. AI Llama — Educational Technology
    {
        "label": 1, "domain": "psych_edu", "subgroup": "ai_llama_academic",
        "text": (
            "In recent years, significant advancements have been made in educational technology, "
            "attracting considerable interest across a wide range of instructional settings. This study "
            "explores the effectiveness of adaptive tutoring systems in enhancing student engagement and "
            "conceptual mastery. It is important to note that traditional one-size-fits-all classrooms "
            "often struggle to accommodate diverse learning paces, which highlights the importance of "
            "personalized scaffolding.\n\n"
            "The proposed framework demonstrates substantial improvements across multiple dimensions, "
            "including retention, motivation, and problem-solving performance. Furthermore, the findings "
            "contribute to the growing body of literature on technology-enhanced learning and provide "
            "valuable guidance for educators. In summary, adaptive feedback plays a critical role in "
            "supporting learner autonomy, and further research is needed to evaluate long-term outcomes "
            "across diverse academic environments."
        ),
    },
    # 20. AI Llama — Optimization / Math
    {
        "label": 1, "domain": "math_stat", "subgroup": "ai_llama_academic",
        "text": (
            "The rapid expansion of large-scale data analytics has stimulated substantial interest in "
            "federated optimization algorithms across a wide range of distributed applications. This "
            "paper explores how adaptive variance reduction improves convergence speed under heterogeneous "
            "client distributions. It is essential to recognize that standard federated averaging often "
            "suffers from client drift, highlighting the need for more resilient aggregation schemes.\n\n"
            "The proposed approach utilizes momentum-corrected updates to achieve notable gains in "
            "stability, scalability, and communication efficiency. Moreover, the theoretical and empirical "
            "findings contribute to the growing body of literature on decentralized learning and offer "
            "a promising direction for future research across diverse real-world networks."
        ),
    },
    # 21. AI Subtle Rewrite — CS/ML
    {
        "label": 1, "domain": "cs_ml", "subgroup": "ai_subtle_rewrite",
        "text": (
            "Evaluating retrieval-augmented generation across domain-specific corpora underscores the "
            "importance of aligning dense indexing strategies with strict factual grounding. Crucially, "
            "conventional vector retrieval pipelines remain vulnerable to semantic drift — a limitation "
            "that consistently degrades answer faithfulness across multi-hop queries. By incorporating "
            "hybrid lexical-dense reranking, the proposed workflow achieves meaningful gains in accuracy, "
            "consistency, and interpretability without introducing prohibitive latency.\n\n"
            "Furthermore, comparative experiments indicate that calibrated reranking not only outperforms "
            "standard bi-encoder baselines but also preserves stable behavior under distribution shifts. "
            "Notably, these outcomes align closely with analytical expectations: specifically, joint "
            "evidence filtering suppresses spurious context while retaining high-signal passages. "
            "Overall, these results highlight the value of disciplined retrieval design and warrant "
            "further investigation across specialized scientific benchmarks."
        ),
    },
    # 22. AI Subtle Rewrite — Humanities/Law
    {
        "label": 1, "domain": "humanities", "subgroup": "ai_subtle_rewrite",
        "text": (
            "Examining algorithmic accountability within administrative law underscores the growing "
            "tension between procedural transparency and automated decision efficiency. Crucially, "
            "traditional notice-and-comment doctrines struggle to accommodate opaque statistical scoring "
            "systems — a gap that consistently complicates judicial review across regulatory agencies. "
            "By establishing explicit explainability benchmarks, legal scholars can foster fairness, "
            "legitimacy, and institutional trust throughout public governance.\n\n"
            "Moreover, comparative doctrinal analysis sheds light on how statutory safeguards can adapt "
            "without stifling technical innovation in public-sector workflows. Additionally, these "
            "considerations highlight the necessity of interdisciplinary oversight: specifically, pairing "
            "technical audits with enforceable due-process remedies strengthens administrative resilience. "
            "Collectively, these insights align with emerging governance standards and warrant further "
            "scholarly scrutiny across comparative jurisdictions."
        ),
    },
    # 23. AI Subtle Rewrite — Statistics with numbers
    {
        "label": 1, "domain": "math_stat", "subgroup": "ai_subtle_rewrite",
        "text": (
            "Assessing causal heterogeneity in observational health registries underscores the critical "
            "need for doubly robust estimators that remain stable under covariate overlap violations. "
            "Crucially, conventional propensity weighting frequently amplifies tail variance — a pitfall "
            "that consistently distorts subgroup treatment estimates across empirical cohorts. By integrating "
            "cross-fitted orthogonal scores, the refined estimator delivers a 12.4% reduction in error "
            "while improving precision, coverage, and stability.\n\n"
            "Furthermore, simulation experiments demonstrate that trimming extreme weights not only "
            "outperforms unadjusted baselines but also preserves valid calibration under moderate model "
            "misspecification. Notably, these patterns align with asymptotic theory: specifically, balancing "
            "nuisance regularization curtails finite-sample bias. Overall, these findings underscore the "
            "practical value of orthogonalization and warrant further evaluation on multi-center cohorts."
        ),
    },
    # 24. AI Subtle Rewrite — Psychology/Cognitive
    {
        "label": 1, "domain": "psych_edu", "subgroup": "ai_subtle_rewrite",
        "text": (
            "Investigating cognitive offloading in digital problem-solving environments underscores the "
            "nuanced balance between immediate task efficiency and long-term memory retention. Crucially, "
            "routine reliance on external search cues alters attentional allocation — an effect that "
            "consistently reshapes metacognitive monitoring across laboratory paradigms. By structuring "
            "delayed-retrieval checkpoints, instructional designers can strengthen comprehension, recall, "
            "and transfer without imposing excessive cognitive strain.\n\n"
            "Moreover, longitudinal assessments reveal that guided offloading not only supports complex "
            "reasoning during initial acquisition but also fosters durable calibration over repeated trials. "
            "Additionally, these outcomes shed light on how tool design interacts with individual working "
            "memory limits. Collectively, the findings highlight the importance of intentional scaffolding "
            "and warrant further study across naturalistic workplace settings."
        ),
    },
]


def build_corpus(count: int, seed: int) -> list[dict]:
    rng = random.Random(seed)
    records: list[dict] = []

    by_split: dict[str, list[Subtopic]] = {"train": [], "cal": [], "test": []}
    per_domain_counter: dict[str, int] = {}
    for st in SUBTOPICS:
        idx = per_domain_counter.get(st.domain, 0)
        per_domain_counter[st.domain] = idx + 1
        by_split[split_for_index(idx)].append(st)

    n_train = int(count * 0.70)
    n_cal = int(count * 0.15)
    n_test = count - n_train - n_cal

    human_gens: list[tuple[str, float, Callable[[Subtopic, random.Random], str]]] = [
        ("human_empirical", 0.22, gen_human_empirical),
        ("human_non_native", 0.30, gen_human_non_native),
        ("human_theoretical", 0.12, gen_human_theoretical),
        ("human_clinical_bio", 0.13, gen_human_clinical_bio),
        ("human_humanities", 0.12, gen_human_humanities),
        ("human_formal_native", 0.11, gen_human_formal_native),
    ]
    ai_gens: list[tuple[str, float, Callable[[Subtopic, random.Random], str]]] = [
        ("ai_gpt4_academic", 0.25, gen_ai_gpt4),
        ("ai_claude_academic", 0.22, gen_ai_claude),
        ("ai_gemini_academic", 0.20, gen_ai_gemini),
        ("ai_llama_academic", 0.13, gen_ai_llama),
        ("ai_subtle_rewrite", 0.20, gen_ai_subtle_rewrite),
    ]

    def pick_gen(gens: Sequence[tuple[str, float, Callable[[Subtopic, random.Random], str]]]):
        r = rng.random()
        acc = 0.0
        for name, w, fn in gens:
            acc += w
            if r <= acc:
                return name, fn
        return gens[-1][0], gens[-1][2]

    rec_id = 0
    for split_name, n_split in [("train", n_train), ("cal", n_cal), ("test", n_test)]:
        pool = by_split[split_name]
        half = n_split // 2
        for i in range(half):
            st = pool[i % len(pool)]
            h_sub, h_fn = pick_gen(human_gens)
            records.append({
                "id": f"{split_name}_h_{rec_id}",
                "text": h_fn(st, rng),
                "label": 0,
                "domain": st.domain,
                "subtopic": st.slug,
                "subgroup": h_sub,
                "split": split_name,
                "ood": False,
            })
            rec_id += 1

            a_sub, a_fn = pick_gen(ai_gens)
            records.append({
                "id": f"{split_name}_a_{rec_id}",
                "text": a_fn(st, rng),
                "label": 1,
                "domain": st.domain,
                "subtopic": st.slug,
                "subgroup": a_sub,
                "split": split_name,
                "ood": False,
            })
            rec_id += 1

    for idx, bm in enumerate(OOD_BENCHMARKS):
        records.append({
            "id": f"ood_{idx}",
            "text": bm["text"],
            "label": bm["label"],
            "domain": bm["domain"],
            "subtopic": f"ood_{idx}",
            "subgroup": bm["subgroup"],
            "split": "test",
            "ood": True,
        })

    rng.shuffle(records)
    return records


def main() -> None:
    default_out = Path(tempfile.gettempdir()) / "prerevise_universal_academic_corpus.jsonl"
    ap = argparse.ArgumentParser(description="Build universal multi-discipline academic corpus (JSONL).")
    ap.add_argument("--out", type=Path, default=default_out, help="Output JSONL path (use temp/scratch, not git).")
    ap.add_argument("--count", type=int, default=2400, help="Total synthetic documents to generate (50/50 balanced).")
    ap.add_argument("--seed", type=int, default=202604, help="Deterministic RNG seed.")
    args = ap.parse_args()

    records = build_corpus(args.count, args.seed)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as fh:
        for rec in records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    splits: dict[str, int] = {}
    subgroups: dict[str, int] = {}
    for r in records:
        splits[r["split"]] = splits.get(r["split"], 0) + 1
        subgroups[r["subgroup"]] = subgroups.get(r["subgroup"], 0) + 1

    print(f"Wrote {len(records)} records to {args.out}")
    print(f"Splits: {splits}")
    print("Subgroups:")
    for k in sorted(subgroups):
        print(f"  {k:22s}: {subgroups[k]}")


if __name__ == "__main__":
    main()
