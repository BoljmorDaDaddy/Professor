# ProfessorAI Evaluation

## Hypothesis and fairness

Multi-agent orchestration may improve prerequisite handling, assessment independence, source use and practical verification at the cost of latency and tokens. The evaluation must allow this hypothesis to be false.

Baseline and multi-agent systems use the same exact model/provider, generation settings, context limits, questions, student profiles, source material and lab verifiers. The baseline uses one general-purpose tutor invocation without specialist orchestration.

## Dataset

Start with approximately 25 conceptual/adaptive questions, five practical tasks and six examination scenarios across novice, knowledgeable and misconception-specific profiles. Add namespace, scheduling, optimization and etcd questions with their content packs. Reference answers and rubrics are authored before comparative runs.

## Metrics

| Dimension | Measurement |
|---|---|
| Technical accuracy | Blind rubric score and verified factual errors |
| Explanation depth | Causal, mechanism and implementation coverage |
| Mathematical foundations | Correct formulation; N/A where inappropriate |
| Prerequisites | Required concepts without excessive dependencies |
| Adaptability | Paired novice/expert/misconception behavior |
| Practical success | Objective verifier pass rate; unsafe actions separately |
| Examination quality | Rubric alignment, non-leakage, feedback and diagnostic value |
| Source reliability | Real retrieval, exact excerpt and actual claim support scored separately |
| Visual quality | Technical correctness as well as successful rendering |
| Latency | End-to-end and per-agent p50/p95 |
| Tokens | Actual totals across nested agent, research and visual calls |

Blinded human review is preferred for qualitative judgments. An LLM judge may assist but is not ground truth; model/version and judgments are recorded separately.

## Reproducibility

Record UTC time, Git commit, provider/model/parameters, prompt/content versions, raw outputs, agent/source traces, measured latency, actual or explicitly estimated usage, lab logs, verifier outcomes and failures. Repeat stochastic comparisons and report variability rather than claiming superiority from one small run.

```text
evals/results/<run-id>/
  config.json
  questions.json
  baseline_outputs.jsonl
  multi_agent_outputs.jsonl
  judgments.jsonl
  lab_results.jsonl
  metrics.json
  report.md
```

## Executed results

Three paired runs exist with `minimaxai/minimax-m3.1-flash`; raw artifacts are retained rather than replaced:

1. `20261209T180651-44e7b443`: baseline cited required sources, but Dean misrouted both multi-agent questions to the new OSTEP process source. Required-source checks failed.
2. `20261209T182639-b1fa0959`: Dean returned contradictory `unsupported` decisions, so no lesson or visual was produced. Low token use was not treated as efficiency.
3. `20261210T011417-f233f4f4`: after observable curriculum guards, both systems completed both questions, cited all required sources and produced valid multi-agent Mermaid.

Latest measured operational results:

| Question | Baseline latency/tokens | Multi-agent latency/tokens |
|---|---:|---:|
| Why containers exist | 8,985 ms / 863 | 20,640 ms / 1,987 |
| Namespace mechanism | 10,329 ms / 925 | 46,328 ms / 1,975 |

These are small provider-dependent samples, not evidence of statistical or teaching superiority. The failed runs directly caused routing fixes and regression tests.

An `ai-assisted-rubric-v1` review is saved beside the latest raw outputs as `ai_review.jsonl` and `ai_review.md`. It finds that both container answers omit dependency packaging/repeatability, while multi-agent adds useful diagrams and clearer evidence limits. The baseline namespace answer is already accurate and cheaper. These AI-assisted scores are not human validation or ground truth; human review and adaptability testing remain pending.

A second paired run, `20261210T062204-4bc0a326`, covers Kubernetes scheduling and etcd consistency. Both systems cited every required source. Multi-agent cost 2,540 tokens/81,203 ms for scheduling versus 1,129/28,922 ms for baseline, and 3,128/128,734 ms for etcd versus 1,012/84,766 ms. AI review finds strong answers from both systems, with no correctness advantage demonstrated for the extra cost. The scheduling multi-agent response did not generate a visual; the etcd response included a valid replication diagram.
