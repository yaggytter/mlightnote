.PHONY: ontology ontology-check ontology-commits vuln web-test web-typecheck web-build web-dev e2e test verify deploy docker-smoke

# Known vulnerabilities (build tools too: they write what we publish), and
# the registry's signatures on what is installed.
vuln:
	npm audit --audit-level=high
	npm audit signatures

web-test:
	npm run test --workspace mlightnote-web

web-typecheck:
	npm run typecheck --workspace mlightnote-web

web-build:
	npm run build --workspace mlightnote-web

web-dev:
	npm run dev --workspace mlightnote-web

e2e:
	npm run test:e2e

# Rebuild and restart the static site so the latest code is live at
# http://127.0.0.1:$${MLIGHTNOTE_PORT:-8080}, then smoke-test it in a real
# browser (production build, nginx, CSP).
deploy:
	docker compose build
	docker compose up -d --wait --remove-orphans
	$(MAKE) docker-smoke

docker-smoke:
	node_modules/.bin/playwright test --config playwright.docker.config.ts

test: web-test

verify: web-test web-typecheck web-build

# Ontology-driven development (ontology/, skills/ontology-driven-development/).
OONT := node_modules/.bin/oont
ONTOLOGY_CODE := --code web/src --code e2e

# The ontology itself: run after every edit of ontology/*.oont.yaml.
ontology-check:
	$(OONT) validate --strict ontology

# The ontology against the code: every action has an implementation and
# tests, and every rejection condition has a test.
ontology: ontology-check
	$(OONT) trace --strict ontology $(ONTOLOGY_CODE)
	$(OONT) coverage --strict ontology $(ONTOLOGY_CODE)

# Commits that change code name elements that were already in the ontology.
# 453dd52 is the first commit of the ontology; older history has no trailers.
ontology-commits:
	$(OONT) commits origin/main..HEAD --ontology ontology/mlightnote.oont.yaml $(ONTOLOGY_CODE) --since 453dd52
