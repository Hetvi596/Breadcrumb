Act as an AI evaluation engineer, product strategist, and hackathon reviewer. Help me choose a strong, feasible idea for the Innodata Frontier AI Hackathon 2026.

First, read the official event page:
https://hack2skill.com/event/innodata

Verify the latest requirements, dates, tracks, and judging criteria. Prefer official sources. If you cannot access something, state what is unverified and proceed with clearly stated assumptions.

CONTEXT

I am a B.Tech CSE (AI/ML) student with experience building full-stack applications and participating in hackathons. I want to build a proper platform with a clear purpose, complete user workflow, and potential beyond the competition.

I have already built an industrial I/O-signal project called I/O Signal Sudoku/Tessera for another hackathon. Do not suggest reusing or repackaging it. Exclude industrial signal mapping, wiring diagrams, and closely related ideas.

Previous brainstorming included floorplan accessibility testing and a general visual AI evaluation platform. These are unselected suggestions, not requirements. Explore fresh directions independently.

HACKATHON REQUIREMENTS TO VERIFY

The published challenge has two tracks:

1. Coding Task Factory
Build a reusable strategy using an organiser-supplied repository and task interface. Generate feature-development tasks with:
- Clear, achievable requirements.
- Working reference implementations.
- Feature tests and regression checks.
- Task packages associated with the starting repository version.
- Evidence that tasks are solvable and tests detect incorrect implementations.

Do not assume we can substitute an arbitrary repository for the supplied one.

2. Visual Task Factory
Choose a practical visual-understanding problem and build a reusable pipeline that:
- Generates synthetic images.
- Generates questions requiring genuine visual understanding.
- Produces reference answers verified independently of the evaluated model.
- Evaluates frontier multimodal models.
- Produces meaningful findings about model strengths and weaknesses.

Published indicative judging weights:
- Working implementation and repeatability: 25%.
- Validity and validation evidence: 25%.
- Meaningful variation: 20%.
- Original approach and engineering judgment: 15%.
- Practical impact and communication: 15%.

The public page previously listed submission on 6 December 2026 and the grand finale on 20 December in New Delhi. Verify these dates and do not invent a deadline time or timezone.

WHAT I WANT

Find an idea that satisfies BOTH:
A. A technically strong task-generation and evaluation pipeline aligned with one official track.
B. A useful platform that identifiable users would return to after the hackathon.

The platform should have a complete workflow around the core engine. Accounts, dashboards, uploads, and reports alone do not make an idea strong.

Consider both tracks before recommending one. Do not assume the visual track is automatically better.

Avoid:
- Generic chatbot or RAG applications.
- Thin wrappers around model APIs.
- Broad “all-in-one AI platforms” without a focused initial use case.
- Existing products with an AI feature added superficially.
- Datasets whose answers are generated and approved by the same LLM.
- Image questions answerable from wording or label patterns without examining the image.
- Cosmetic variation presented as meaningful task diversity.
- Tasks that are difficult only because images are unreadable or evidence is missing.
- Proposals requiring expensive training, proprietary datasets, or unavailable hardware.
- Unsupported claims that an idea is unique, guaranteed to win, or commercially validated.

ASSUME

- A team of 3–4 student developers.
- Standard laptops.
- Limited API budget; organiser-provided access is subject to confirmation.
- A short build window ending at the verified submission deadline.
- Strong preference for an end-to-end working prototype over a large unfinished feature list.
- We can build web interfaces, backend services, Python pipelines, databases, and API integrations.

YOUR PROCESS AND OUTPUT

1. Explain briefly what the organisers are actually evaluating and what would distinguish a strong submission.

2. Generate six genuinely different platform ideas across multiple domains. Include credible options from both tracks.

For each idea, provide:
- Working name and one-sentence pitch.
- Target user and the concrete problem they face.
- Why the user would return to the platform.
- Exact hackathon track and fit.
- Main user journey.
- Core generation mechanism.
- How reference answers or implementations are independently validated.
- How tasks vary in behavior or reasoning, beyond names and appearance.
- What models are evaluated and how scoring works.
- Feasible MVP versus later product expansion.
- Biggest technical risk.
- Main reason judges might reject or undervalue it.

3. Compare the six ideas in a compact table using the published judging criteria, plus feasibility and platform usefulness. Mark scores as your qualitative judgment, explain the tradeoffs, and do not invent winning probabilities.

4. Research the three strongest ideas against existing products, benchmarks, and papers. Use primary sources where possible.
- Identify what already exists.
- Explain the proposed contribution precisely.
- Distinguish evidence from inference.
- Do not claim that failing to find a competitor proves originality.

5. Select ONE strongest idea for my situation. Challenge your own recommendation:
- What could make it look impressive but technically weak?
- What hidden dependency could block delivery?
- What is its strongest competing idea?
- Under what conditions would you change your recommendation?

6. For the selected idea, provide:
- A submission-ready abstract of approximately 150 words.
- A concrete example showing generated input, task, verified answer, model response, and scoring.
- Label any illustrative results clearly; do not invent measured performance.
- Five or six essential platform screens and their purpose.
- A practical architecture and suggested stack.
- A reproducible validation plan, including unseen test cases and checks for answer leakage.
- A build plan for the remaining time and division of work across 3–4 people.
- A compelling three-minute demo sequence.
- Features to postpone.
- Participant-only requirements we must confirm before implementation.

Be candid, specific, and selective. Recommend the idea with the best combination of rigorous engineering, feasible delivery, useful platform behavior, and a convincing demonstration—not merely the most ambitious description.

Ask at most three clarification questions only if they materially affect the choice. Otherwise, proceed with stated assumptions.
