"""Hit every route of the example app once.

Usage: python smoke.py [base_url]   (default http://127.0.0.1:8001)
"""

import sys

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8001"
ROUTES = ["/", "/slow?ms=600", "/boom", "/courses/1", "/courses/999", "/llm"]

with httpx.Client(base_url=BASE, timeout=10) as client:
    for path in ROUTES:
        r = client.get(path)
        print(f"{r.status_code}  GET {path}")
