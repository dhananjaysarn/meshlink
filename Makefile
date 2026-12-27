test:      ## run everything that can run here
	cd sim && python3 -m unittest
	@command -v cargo >/dev/null && (cd core && cargo test) || echo "cargo not found - skipped Rust"
context:   ## ~1 KB project summary to paste into a new AI session
	python3 tools/context.py
