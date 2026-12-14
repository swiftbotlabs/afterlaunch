#!/usr/bin/env python3
"""Share images (1200x630) drawn from stats.json: public/og.png and public/og/<launchpad>.png.
Every number on a card comes from stats.json; cards say where the data comes from."""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.environ.get("LT_PUB", os.path.join(os.path.dirname(HERE), "public"))
STATS = os.environ.get("LT_OUT", os.path.join(PUB, "data", "stats.json"))
F = os.path.join(HERE, "fonts")
PAPER, INK, INK2, INK3, RULE, LINE = "#F3F5F1", "#17212B", "#4A5561", "#7A848E", "#D8DDD5", "#2F55D4"
CHECKS = [1, 6, 12, 24, 72, 168, 336, 720]
LBL = {0: "launch", 1: "1h", 6: "6h", 12: "12h", 24: "1 day", 72: "3 days", 168: "7 days", 336: "14 days", 720: "30 days"}

def font(name, size):
    return ImageFont.truetype(os.path.join(F, name), size)

def pct(p):
    return "–" if p is None else (f"{p:.1f}%" if p < 10 else f"{round(p)}%")

def half(hl):
    if not hl:
        return None
    if "lt" in hl:
        return {1: "an hour", 6: "6 hours", 12: "12 hours", 24: "a day"}.get(hl["lt"], LBL.get(hl["lt"], str(hl["lt"]) + "h"))
    h = hl["h"]
    return f"{round(h * 60)} minutes" if h < 2 else f"{h:.1f} hours" if h < 48 else f"{h / 24:.1f} days"

def wrap(d, text, fnt, width):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=fnt) <= width:
            cur = t
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines

def card(title, sub, lp, out, stamp):
    im = Image.new("RGB", (1200, 630), PAPER)
    d = ImageDraw.Draw(im)
    # brand
    d.line([(64, 52), (64, 84), (104, 84)], fill=INK3, width=3)
    d.line([(70, 58), (78, 58), (78, 67), (86, 67), (86, 74), (94, 74), (94, 78), (102, 78)], fill=LINE, width=4, joint="curve")
    d.text((116, 50), "Afterlaunch", font=font("Newsreader-Medium.ttf", 36), fill=INK)
    y = 118
    tf = font("Newsreader-Medium.ttf", 58)
    for ln in wrap(d, title, tf, 560)[:4]:
        d.text((64, y), ln, font=tf, fill=INK); y += 66
    sf = font("PublicSans-Regular.ttf", 24)
    y += 12
    for ln in wrap(d, sub, sf, 540)[:4]:
        d.text((64, y), ln, font=sf, fill=INK2); y += 34
    # curve panel
    X0, Y0, X1, Y1 = 660, 120, 1140, 500
    d.rectangle([X0 - 20, Y0 - 62, X1 + 20, Y1 + 50], fill="#FBFCFA", outline=RULE, width=2)
    sm = font("PublicSans-Regular.ttf", 17)
    for p in (0, 50, 100):
        yy = Y0 + (1 - p / 100) * (Y1 - Y0)
        d.line([(X0 + 36, yy), (X1, yy)], fill=RULE, width=1)
        d.text((X0 + 28, yy - 10), f"{p}%", font=sm, fill=INK3, anchor="ra")
    xs = [0] + CHECKS
    xi = lambda t: X0 + 36 + xs.index(t) / (len(xs) - 1) * (X1 - X0 - 36)
    yi = lambda v: Y0 + (1 - v / 100) * (Y1 - Y0)
    if lp and len(lp["curve"]) >= 1:
        pts = [(xi(0), yi(100))] + [(xi(c["t"]), yi(c["trading"])) for c in lp["curve"]]
        d.line(pts, fill=LINE, width=6, joint="curve")
        for x, yv in pts[1:]:
            d.ellipse([x - 6, yv - 6, x + 6, yv + 6], fill=LINE)
    for t in (0, 6, 24, 168, 720):
        d.text((xi(t), Y1 + 14), LBL[t], font=sm, fill=INK3, anchor="ma")
    d.text((X0 - 4, Y0 - 50), "Share still trading, by age", font=font("PublicSans-SemiBold.ttf", 18), fill=INK2)
    foot = font("PublicSans-Regular.ttf", 19)
    d.text((64, 572), f"Data by CoinGecko API and Solana mainnet. {stamp}", font=foot, fill=INK3)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, optimize=True)

def main():
    st = json.load(open(STATS))
    stamp = "Updated " + st["generated_at"][:10] + "."
    lps = {l["id"]: l for l in st["launchpads"]}
    pf = lps.get("pump-fun")
    tot = sum(l["launched_24h"] for l in st["launchpads"])
    hl = half(pf["half_life"]) if pf else None
    title = f"Half of pump.fun tokens stop trading within {hl}." if hl else "How long do new Solana tokens last?"
    sub = f"{tot:,} tokens launched on Solana launchpads in the last 24 hours. Live survival curves for each launchpad."
    card(title, sub, pf, os.path.join(PUB, "og.png"), stamp)
    n = 1
    for lid, lp in lps.items():
        if len(lp["curve"]) < 2:
            continue
        h = half(lp["half_life"])
        d1 = next((c for c in lp["curve"] if c["t"] == 24), None)
        t = f"{lp['name']} tokens: half stop trading within {h}." if h else f"How long {lp['name']} tokens last"
        s = f"{lp['launched_24h']:,} launched in the last 24 hours." + (f" {pct(d1['trading'])} still trading after a day ({d1['n']:,} tokens followed)." if d1 else "")
        card(t, s, lp, os.path.join(PUB, "og", lid + ".png"), stamp)
        n += 1
        # the preview card behind every shared token check (/t/<mint>) from this launchpad
        if d1:
            ct = f"Before you buy a new {lp['name']} token: {pct(d1['trading'])} still trade a day later."
            cs = f"Base rate over {d1['n']:,} {lp['name']} tokens, not a forecast. Check any token's age, trading and mint and freeze authority."
            card(ct, cs, lp, os.path.join(PUB, "og", "check-" + lid + ".png"), stamp)
            n += 1
    print(f"og cards: {n}")

if __name__ == "__main__":
    main()
