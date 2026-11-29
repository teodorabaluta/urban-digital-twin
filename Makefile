PROJECT  ?= urban-digital-twin
APPS     := ai backend frontend

export COMPOSE_PROJECT_NAME := $(PROJECT)

.PHONY: up stop logs ps import geocode

# Rebuilds ai, backend and frontend from scratch; the database is left untouched
# (started only if it is not already running, its volume is never removed).
# The schema is applied idempotently. The CSV seeds empty tables and backfills assessment years on existing rows.
up:
	docker compose up -d --wait db
	docker compose exec -T db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < db/init.sql
	docker compose rm -sf $(APPS)
	-for app in $(APPS); do docker rmi -f $$(docker images -q $(PROJECT)-$$app) 2>/dev/null; done
	docker compose up -d --build --wait $(APPS)
	docker compose exec -T backend npm run import
	docker compose exec -T backend npm run geocode
	docker compose ps

stop:
	docker compose stop $(APPS)

logs:
	docker compose logs -f $(APPS)

ps:
	docker compose ps

import:
	docker compose exec backend npm run import

geocode:
	docker compose exec backend npm run geocode
