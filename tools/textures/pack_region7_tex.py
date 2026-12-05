# Region 7 terrain test: the Crusader coast sheets as data URLs for the game bundle (data/gen/region7_tex.json).
# Stone and wood sheets go in at 512 px, plant sheets (alpha) at 1024 px colour and 512 px relief.
import json, base64, io, os
from PIL import Image
D = 'models/textures/crusader_coast'
S = json.load(open(f'{D}/sheets.json'))
out = {}
def url(img, fmt, q=84):
    b = io.BytesIO()
    if fmt == 'png': img.save(b, 'PNG', optimize=True)
    else: img.convert('RGB').save(b, 'JPEG', quality=q)
    return f'data:image/{"png" if fmt == "png" else "jpeg"};base64,' + base64.b64encode(b.getvalue()).decode()
for k, v in S.items():
    if k == 'coast_tiles': continue  # not used by any model yet
    plant = k.startswith('cc_')
    col = Image.open(f'{D}/{v["col"]}')
    nrm = Image.open(f'{D}/{v["nrm"]}').resize((512, 512), Image.LANCZOS)
    alpha = bool(v.get('alpha'))
    col = col.resize((1024, 1024) if alpha else (512, 512), Image.LANCZOS)
    out[k] = {'tile': v['tile'], 'alpha': alpha, 'strips': bool(v.get('strips')), 'col': url(col, 'png' if alpha else 'jpg'), 'nrm': url(nrm, 'jpg', 88)}
json.dump(out, open('data/gen/region7_tex.json', 'w'))
print('bytes', os.path.getsize('data/gen/region7_tex.json'))
