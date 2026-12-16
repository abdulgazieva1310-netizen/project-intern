"""The allowed workflow edges for a run."""

TRANSITIONS = {
    "intake": {"pass": "pm", "clarify": "awaiting_clarification", "reject": "rejected", "fail": "escalate"},
    "pm": {"pass": "eng_review", "fail": "escalate"},
    "eng_review": {"pass": "dev", "fail": "escalate"},
    "dev": {"pass": "qa", "fail": "escalate"},
    "qa": {"pass": "qa_security", "retry": "dev", "exhausted": "escalate"},
    "qa_security": {"pass": "deploy_dev", "retry": "dev", "exhausted": "escalate", "fail": "escalate"},
    "deploy_dev": {"pass": "human_gate", "blocked": "human_gate", "fail": "escalate"},
    "human_gate": {"approved": "prod", "pending": "awaiting_human"},
    "prod": {"pass": "complete", "fail": "escalate"},
}

NODE_NAMES = ("intake", "pm", "eng_review", "dev", "qa", "qa_security", "deploy_dev", "human_gate", "prod")


def next_node(current: str, outcome: str) -> str:
    try:
        return TRANSITIONS[current][outcome]
    except KeyError as error:
        raise ValueError(f"Invalid transition: {current} + {outcome}") from error
