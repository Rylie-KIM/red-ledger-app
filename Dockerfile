FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 curl && rm -rf /var/lib/apt/lists/*
COPY requirements-backend.txt .
RUN pip install --no-cache-dir -r requirements-backend.txt
# Explicit allow-list: .env, wallets.json, data/, models/, node_modules/, .venv/ are never copied (also .dockerignore).
COPY redmule/ redmule/
COPY backend/ backend/
COPY demo-ui/ demo-ui/
COPY results.json devnet_tx.csv devnet_scores.csv ringer.py ./
RUN mkdir -p data models
EXPOSE 8000 8001
CMD ["uvicorn", "backend.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
