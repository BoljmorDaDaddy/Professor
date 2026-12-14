# ProfessorAI

## Purpose

ProfessorAI is a local-first adaptive engineering education system. It teaches understanding through first-principles explanations, questioning, practical evidence and independent assessment rather than answer generation alone.

The initial curriculum covers operating-system foundations, Docker and containers, networking, Kubernetes and distributed systems. Subject-independent runtime code loads versioned content packs so new subjects do not require orchestration or persistence redesign.

## Educational contract

Every subject supports prerequisite diagnosis, intuitive and formal explanations, mathematical foundations where relevant, internal mechanisms, visual explanations, practical experiments, independent assessment and remediation.

ProfessorAI must:

- explain mechanisms, not only commands;
- use Socratic hints without disclosing active-exam solutions;
- execute labs only in approved disposable environments;
- retain genuine command output and objective verifier results;
- derive mastery from assessed evidence, never lesson reads;
- expose agent actions, concise decision rationales and source provenance;
- distinguish retrieved evidence from evidence that actually supports a claim.

## MVP scope

Build one complete vertical slice: **Linux processes, containers and isolation**.

The MVP contains approximately 10–12 concepts, a prerequisite diagnostic, three predefined Docker labs, a curated examination bank, sourced lessons with Mermaid diagrams, persistent evidence and recommendations, four genuine runtime agents, an engineering-workspace frontend and a reproducible evaluation runner.

Kubernetes, advanced networking, kind, etcd/Raft, D3 simulations and Manim animations follow in later content phases.

## Runtime decisions

- NVIDIA's OpenAI-compatible API is the default model provider for all runtime agents.
- Ollama remains a configurable local fallback.
- Mermaid renders generated technical diagrams.
- React Flow provides interactive curriculum and mechanism graphs.
- D3 and Manim are deferred until a concrete simulation or animation needs them.
- The backend owns all provider credentials. No key reaches the frontend or Git.

## Agent and evidence visibility

The activity inspector shows real delegation, tool activity, timings, failures, token usage when available and concise model-authored decision summaries. These summaries are inspectable work records, not claims to expose a model's literal internal thoughts.

Sources include official web documentation, man pages, RFCs, papers, source-code revisions, legally obtained books/user PDFs and practical output. Inline citations resolve to exact passages and locators. The system distinguishes requested, retrieved, consulted, cited, rejected and failed sources.

## MVP acceptance scenario

A student can create or reopen a profile, complete a diagnostic, ask why containers exist and how namespaces work, observe separate Dean and Professor calls, inspect sources and diagrams, approve or reject an exact lab plan, see genuine output, complete an examination without answer leakage, receive targeted remediation and restart without losing state. Every mastery score links to its evidence and calculation.

## Assumptions and deferred work

The first release is English-language, local and single-student. Labs are reviewed predefined plans, not arbitrary model-generated host shell sessions. Hosted inference may send student responses and selected source excerpts to NVIDIA; this must be visible to the student.

Deferred: multi-user authentication, Internet deployment, arbitrary shell sessions, unrestricted web crawling, autonomous long-running agents, native mobile apps and claims of psychometrically validated mastery.
