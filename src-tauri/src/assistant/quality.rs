//! Quality label rubric (contract §4). Pure.
use super::*;

fn label_for(v: f64, t: &[f64; 3]) -> QualityLabel {
    if v >= t[2] {
        QualityLabel::Best
    } else if v >= t[1] {
        QualityLabel::Better
    } else if v >= t[0] {
        QualityLabel::Good
    } else {
        QualityLabel::Basic
    }
}

/// basis = Benchmarks when inputs.benchmark_score is Some: label from benchmark_thresholds
/// [Good, Better, Best] (score >= threshold). Otherwise SizeOnly: effective =
/// params_b × quant_factors[quant] (unknown quant ⇒ 0.9), label from size_thresholds_b.
/// Below the first threshold ⇒ Basic. sources/params_b/quant copied from inputs.
pub fn estimate(inputs: &QualityInputs, rubric: &QualityRubric) -> QualityEstimate {
    let (label, basis) = match inputs.benchmark_score {
        Some(score) => (label_for(score, &rubric.benchmark_thresholds), QualityBasis::Benchmarks),
        None => {
            let factor = rubric.quant_factors.get(&inputs.quant).copied().unwrap_or(0.9);
            (label_for(inputs.params_b * factor, &rubric.size_thresholds_b), QualityBasis::SizeOnly)
        }
    };
    QualityEstimate {
        label,
        params_b: inputs.params_b,
        quant: inputs.quant.clone(),
        sources: inputs.sources.clone(),
        basis,
    }
}
