# Related work for the ward version: "Should I check or should I ask?" (collected 2026-10-24)

arXiv items verified via the arXiv API (title, date); classics are standard references.

## 1. Robots and agents that ask for help (when to ask)
- KnowNo: Robots That Ask For Help: Uncertainty Alignment for LLM Planners — arXiv 2307.01928, CoRL 2023. Conformal prediction decides when the planner is unsure enough to ask.
- To Ask or Not To Ask: Human-in-the-loop Contextual Bandits (robot-assisted feeding) — arXiv 2405.06908. Asking as a bandit action with a cost.
- Knowing When to Ask: Resolving Uncertainty in Human-Robot Joint Planning via Explicit Dialogue — arXiv 2603.07822.
- Bayesian Active Learning for Intent Disambiguation in Interactive Robot Planning — arXiv 2609.34270, CoRL 2026.
- Grounding Multimodal LLMs to Embodied Agents that Ask for Help with RL — arXiv 2504.00907.
- Classics: Fong, Thorpe & Baur 2003 "Robot, asker of questions" (RAS); Rosenthal, Biswas & Veloso 2012 (CoBot seeks help, AAAI); Horvitz 1999 mixed-initiative (CHI).
- Difference: they ask because the instruction is ambiguous; we ask because memory may have gone stale, and asking competes with going to look.

## 2. Proactivity and interruption timing
- ProMemAssist: Timely Proactive Assistance Through Working Memory Modeling — arXiv 2507.21378, UIST 2025.
- When Should Robots Intervene? Balancing Engagement and Intrusiveness — arXiv 2609.21734, RO-MAN 2026.
- When May I Help You? Effect of Proactivity on Group Human-Robot Collaboration — arXiv 2606.28469, RO-MAN 2026.
- Foundations of Proactive Agents: Principles, Technical Layers, and Proactivity-Gym — arXiv 2609.37267.
- After Talking with 1,000 Personas: Preference-Aligned Proactive Assistants — arXiv 2602.04000 (mistimed proactivity costs trust).
- Classics: McFarlane & Latorella 2002 (interruption in HCI design).
- Difference: they decide when to offer help; we decide when to request it, with the cost falling on the user.

## 3. Grounding and confirming instructions
- From Wizard-of-Oz Human-Robot Dialogue Collection to a Taxonomy of Robot Response Decisions — arXiv 2609.19447 (acting on incomplete instructions).
- Decision-Theoretic Question Generation for Situated Reference Resolution — arXiv 2110.06288.
- MultiTalk: Introspective and Extrospective Dialogue for Human-Environment-LLM Alignment — arXiv 2409.16455.
- Classics: Clark & Brennan 1991 "Grounding in communication"; Clark 1996 "Using Language".
- Difference: grounding at the moment of instruction is known; we add grounding of cancellations and of deferred orders whose validity decays.

## 4. Trust calibration, confidence display, memory transparency
- Lee & See 2004 (trust in automation); Zhang, Liao & Bellamy 2020 (confidence display and trust calibration, FAT*); Bansal et al. 2019 (mental models of AI, HCOMP); Amershi et al. 2019 (Guidelines for Human-AI Interaction, CHI).
- A Glimpse into Long-term Physical Coexistence with Intelligent Robots — arXiv 2607.11377 (persistent assistant, user-facing interfaces, memory of people).
- Assistance-Seeking in Human-Supervised Autonomy: Role of Trust and Secondary Task Engagement — arXiv 2405.20118.
- Difference: confidence displays exist for one-shot decisions; ours shows a belief that decays over time and a pending agenda.

## 5. Hospital context
- Mutlu & Forlizzi 2008, "Robots in organizations" (TUG delivery robot in hospitals, HRI).
- RFM-HRI: A Multimodal Dataset of Medical Robot Failure, User Reaction and Recovery Preferences — arXiv 2603.05641.
