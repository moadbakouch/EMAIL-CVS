"""Skill alias canonicalization.

The LLM extracts skills with varied spellings ("JS" vs "JavaScript",
"K8s" vs "Kubernetes"). Storing every variant inflates the skill list and
fragments skill-filter recall. This module maps known aliases to a single
canonical form, applied before insertion in `_clean_skill_name`.

Add entries here as you observe new variants in real data. Keys are
lowercased, alphanumeric (and spaces tolerated); values are the canonical
display form. Lookups try both space-preserving and space-stripped keys.
"""
from __future__ import annotations


_RAW_ALIASES: dict[str, str] = {
    # Languages
    "js": "JavaScript",
    "javascript": "JavaScript",
    "ts": "TypeScript",
    "typescript": "TypeScript",
    "py": "Python",
    "python3": "Python",
    "golang": "Go",
    "c sharp": "C#",
    "csharp": "C#",
    "objective c": "Objective-C",
    "objectivec": "Objective-C",

    # Frontend frameworks
    "reactjs": "React",
    "react.js": "React",
    "vuejs": "Vue.js",
    "vue.js": "Vue.js",
    "vue": "Vue.js",
    "angularjs": "Angular",
    "nextjs": "Next.js",
    "next.js": "Next.js",
    "nuxtjs": "Nuxt.js",
    "nuxt.js": "Nuxt.js",
    "tailwind": "Tailwind CSS",
    "tailwindcss": "Tailwind CSS",

    # Backend / runtimes
    "nodejs": "Node.js",
    "node.js": "Node.js",
    "node": "Node.js",
    "expressjs": "Express.js",
    "express.js": "Express.js",
    "fastapi.": "FastAPI",
    "nestjs": "NestJS",
    "nest.js": "NestJS",

    # Databases
    "postgres": "PostgreSQL",
    "postgresql": "PostgreSQL",
    "psql": "PostgreSQL",
    "mysql": "MySQL",
    "mongo": "MongoDB",
    "mongodb": "MongoDB",
    "redis": "Redis",
    "elasticsearch": "Elasticsearch",
    "es": "Elasticsearch",

    # Cloud / DevOps
    "k8s": "Kubernetes",
    "kubernetes": "Kubernetes",
    "gcp": "Google Cloud",
    "google cloud platform": "Google Cloud",
    "aws": "AWS",
    "amazon web services": "AWS",
    "azure": "Azure",
    "ci/cd": "CI/CD",
    "cicd": "CI/CD",
    "github actions": "GitHub Actions",
    "gitlab ci": "GitLab CI",

    # Data / ML
    "ml": "Machine Learning",
    "machine learning": "Machine Learning",
    "ai": "Artificial Intelligence",
    "artificial intelligence": "Artificial Intelligence",
    "nlp": "Natural Language Processing",
    "natural language processing": "Natural Language Processing",
    "computer vision": "Computer Vision",
    "cv": "Computer Vision",  # only when NOT extracted from a CV header — heuristic, accept the risk
    "deep learning": "Deep Learning",
    "dl": "Deep Learning",
    "scikit learn": "scikit-learn",
    "sklearn": "scikit-learn",
    "tensorflow": "TensorFlow",
    "tf": "TensorFlow",
    "pytorch": "PyTorch",
    "huggingface": "Hugging Face",
    "hugging face": "Hugging Face",

    # Mobile
    "react native": "React Native",
    "react-native": "React Native",
    "swift ui": "SwiftUI",
    "swiftui": "SwiftUI",
}


def _normalize_key(name: str) -> str:
    return "".join(ch for ch in name.lower() if ch.isalnum() or ch == " ").strip()


# Pre-build a compact lookup that ignores spaces too.
_COMPACT_ALIASES: dict[str, str] = {
    _normalize_key(k).replace(" ", ""): v for k, v in _RAW_ALIASES.items()
}
_SPACED_ALIASES: dict[str, str] = {_normalize_key(k): v for k, v in _RAW_ALIASES.items()}


def canonicalize_skill(name: str) -> str:
    """Return the canonical form of `name`, or `name` unchanged if no alias matches."""
    if not name:
        return name
    key = _normalize_key(name)
    if not key:
        return name
    if key in _SPACED_ALIASES:
        return _SPACED_ALIASES[key]
    compact = key.replace(" ", "")
    if compact in _COMPACT_ALIASES:
        return _COMPACT_ALIASES[compact]
    return name
