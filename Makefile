.PHONY: setup train train-simulated test run

setup:
	pip install -r requirements.txt
	cd web && npm install

train:
	python -m ml.data_prep
	python -m ml.train_all
	python -m ml.explain
	python -m engine.twin_builder

train-simulated:
	python -m ml.data_prep
	python -m ml.train_all --allow-simulated
	python -m ml.explain
	python -m engine.twin_builder

test:
	python -m pytest -q
	node web/scripts/check-contrast.mjs
	cd web && npm test -- --run && npm run build

run:
	@echo "Start backend: uvicorn api.main:app --host 127.0.0.1 --port 8000"
	@echo "Start frontend: cd web && npm run dev"
