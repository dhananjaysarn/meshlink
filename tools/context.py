"""Print a compact project context (credit saver): paste this instead of re-explaining the project."""
import pathlib
r = pathlib.Path(__file__).resolve().parent.parent
for f in ("PROJECT_STATE.md", "TASKS.md"):
    print(f"## {f}\n{(r / f).read_text().strip()}\n")
print("Rules: small milestones, no rewrites, never claim untested features work, read DECISIONS.md before changing design.")
