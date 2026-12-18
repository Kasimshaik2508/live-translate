import json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(args=["--enable-precise-memory-info"]);pg=b.new_page()
    pg.goto("file:///home/claude/stress/graph.html")
    for n,it in [(50,200),(500,100),(2000,50)]:
        print(json.dumps(pg.evaluate(f"run({n},{it})")))
    for n in (500,2000): print("ego",n,json.dumps(pg.evaluate(f"ego({n},40)")))
    b.close()
