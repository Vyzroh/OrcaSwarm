"""Snap AI-generated pixel-art PNG/JPGs (flat #00FF00 background) to their pixel grid and print palette-char rows.
Usage: python -I tools/sprites/grid.py <cells> <img>...   (cells = grid size across, e.g. 48)"""
import sys
from PIL import Image
PAL = {'.': (0, 255, 0), 'b': (255, 0, 255), 's': (153, 0, 153), 'w': (255, 255, 255), 'o': (26, 26, 26),
       'k': (255, 194, 26), 'd': (184, 134, 11), 'l': (255, 224, 138), 'g': (64, 64, 64)}
def near(c):
    return min(PAL, key=lambda k: sum((a - b) ** 2 for a, b in zip(PAL[k], c)))
def grid(path, n):
    im = Image.open(path).convert('RGB'); W, H = im.size; cw, ch = W / n, H / n
    rows = []
    for y in range(n):
        row = ''
        for x in range(n):
            cx, cy = int((x + .5) * cw), int((y + .5) * ch); r = int(cw * .2)
            px = [im.getpixel((cx + dx, cy + dy)) for dx in (-r, 0, r) for dy in (-r, 0, r)]
            votes = {}
            for p in px: votes[near(p)] = votes.get(near(p), 0) + 1
            row += max(votes, key=votes.get)
        rows.append(row)
    return rows
if __name__ == '__main__':
    n = int(sys.argv[1])
    for p in sys.argv[2:]:
        print('##', p)
        for r in grid(p, n): print(r)
