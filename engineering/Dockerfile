FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=7000 \
    WORKERS=1 \
    MAX_PENDING=4

WORKDIR /app

# OpenSeesPy wheel Linux (~86 MB) membawa solver numerik; tanpa GPU/CUDA.
RUN pip install --no-cache-dir openseespy==3.8.0.0 \
    && useradd --create-home --shell /usr/sbin/nologin solver \
    && chown -R solver /app

COPY --chown=solver:solver frame_solver.py server.py ./

USER solver

EXPOSE 7000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7000/health', timeout=4)"

CMD ["python", "server.py"]
