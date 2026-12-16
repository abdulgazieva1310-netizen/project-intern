"""Builds the load-test chart for the deck from the numbers in docs/load-testing/REPORT.md."""
tiers = ["1K", "5K", "10K", "25K", "50K", "75K", "100K"]
target = [2.5, 12.5, 25, 62.5, 125, 187.5, 250]
before = [1.9, 9.2, 18.6, 46.5, 71.7, 65.7, 60.0]
after = [1.9, 9.3, 18.5, 46.8, 93.2, 129.7, 132.6]
W, H, L, R, T, B = 620, 330, 52, 120, 16, 40
pw, ph = W - L - R, H - T - B
ymax = 260
x = lambda i: L + i * pw / (len(tiers) - 1)
y = lambda v: T + ph - v / ymax * ph
out = [f'<svg viewBox="0 0 {W} {H}" width="{W}" height="{H}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, Arial, sans-serif">']
for v in range(0, 251, 50):
    out.append(f'<line x1="{L}" x2="{L+pw}" y1="{y(v):.1f}" y2="{y(v):.1f}" stroke="#e6e6e6" stroke-width="1"/>')
    out.append(f'<text x="{L-8}" y="{y(v)+4:.1f}" font-size="12" fill="#666" text-anchor="end">{v}</text>')
for i, t in enumerate(tiers):
    out.append(f'<text x="{x(i):.1f}" y="{H-B+20}" font-size="12" fill="#666" text-anchor="middle">{t}</text>')
out.append(f'<text x="{L}" y="{H-4}" font-size="11" fill="#666">users in the peak hour (tier)</text>')
out.append(f'<text x="12" y="{T+ph/2}" font-size="11" fill="#666" transform="rotate(-90 12 {T+ph/2})" text-anchor="middle">requests / s</text>')
def line(vals, color, dash="", width=2):
    pts = " ".join(f"{x(i):.1f},{y(v):.1f}" for i, v in enumerate(vals))
    s = f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round"{dash}/>'
    if not dash:
        s += "".join(f'<circle cx="{x(i):.1f}" cy="{y(v):.1f}" r="4" fill="{color}" stroke="#fff" stroke-width="2"/>' for i, v in enumerate(vals))
    return s
out.append(line(target, "#999999", ' stroke-dasharray="5 5"'))
out.append(line(before, "#f47230"))
out.append(line(after, "#257de0"))
lx = L + pw + 10
for label, val, col in (("target", target[-1], "#191919"), ("after fixes", after[-1], "#191919"), ("before", before[-1], "#191919")):
    out.append(f'<text x="{lx}" y="{y(val)+4:.1f}" font-size="13" fill="{col}">{label} · {val:g}</text>')
out.append("</svg>")
open("rps-chart.svg", "w").write("\n".join(out))
