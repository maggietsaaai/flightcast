import asyncio, sys, os
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
        b = await p.chromium.launch(proxy={"server": proxy, "bypass": "localhost,127.0.0.1"} if proxy else None, args=["--ignore-certificate-errors"])
        for w, h, tag in [(1440, 900, "desk"), (390, 844, "mobile")]:
            pg = await b.new_page(viewport={"width": w, "height": h}, ignore_https_errors=True)
            logs = []
            pg.on("console", lambda m: logs.append(m.text)); pg.on("pageerror", lambda e: logs.append("ERR " + str(e)))
            await pg.goto("http://localhost:8765/index.html", wait_until="networkidle")
            await pg.screenshot(path=f"/tmp/{tag}_home.png")
            await pg.goto("http://localhost:8765/index.html?from=ORD&to=LGA", wait_until="networkidle")
            await pg.wait_for_timeout(1500)
            await pg.screenshot(path=f"/tmp/{tag}_app.png", full_page=(tag=="mobile"))
            if tag == "desk":
                await pg.click("#wx-o .chip[data-k=storm]"); await pg.wait_for_timeout(400)
                await pg.screenshot(path="/tmp/desk_storm.png")
                await pg.goto("http://localhost:8765/index.html?from=CMI&to=LAX", wait_until="networkidle"); await pg.wait_for_timeout(800)
                await pg.screenshot(path="/tmp/desk_noroute.png")
                await pg.goto("http://localhost:8765/index.html", wait_until="networkidle")
                await pg.click("#origin"); await pg.keyboard.type("chicago"); await pg.wait_for_timeout(300)
                await pg.screenshot(path="/tmp/desk_dd.png", clip={"x":0,"y":0,"width":1440,"height":700})
            print(tag, logs[:8])
        await b.close()
asyncio.run(main())
