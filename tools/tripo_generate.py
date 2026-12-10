"""Generate props with Tripo (text → textured 3D model) and download the GLBs.

  TRIPO_API_KEY=... python tools/tripo_generate.py OUTDIR [name ...]

The key comes from the environment only: never write it into this public repo. Raw downloads
go to OUTDIR (keep it outside the repo); run tools/blender/prep_prop.py on each to make the
small Draco/WebP GLBs that live in assets/models/.
"""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = 'https://api.tripo3d.ai/v2/openapi'
KEY = os.environ['TRIPO_API_KEY']
UA = 'Mozilla/5.0 (asset-pipeline)'  # the API front end rejects urllib's default agent

PROMPTS = {
    'machine': 'a single group head commercial espresso machine, brushed stainless steel body with polished copper side panels, round pressure gauge on the front, black drip tray, steam wand on the right side, realistic product model',
    'machine2': 'a wide commercial espresso machine, brushed stainless steel body with polished copper side panels, one round pressure gauge on the front, a single empty group head with no portafilter attached, black drip tray grille, cup warmer tray on top, realistic product model',
    'grinder': 'a commercial espresso coffee grinder, matte black body, tall clear bean hopper full of dark roasted coffee beans on top, stainless steel spout and portafilter fork, realistic product model',
    'kettle': 'a matte black gooseneck pour-over coffee kettle with a walnut wood handle and knob, realistic product model',
    'pitcher': 'a polished stainless steel milk frothing pitcher with a sharp pouring spout and a loop handle, realistic product model',
    'drone': 'a white hexacopter delivery drone with six arms and black propellers, a rounded white central body and a black cargo box hanging underneath, clean modern industrial design',
    'plant': 'a lush monstera plant in a round matte terracotta pot, realistic',
    'sack': 'a burlap coffee bean sack, open at the top and overflowing with dark roasted coffee beans, realistic',
    'ella': 'a friendly female humanoid robot barista, glossy white plastic body shell with dark graphite joints and warm orange accent light strips, rounded helmet head with one large smooth black glass visor face screen and small round headphones, wearing a brown leather barista apron, slender arms, articulated robotic hands, standing in a T-pose, full body, clean stylized product design',
    'croissants': 'a round white ceramic plate stacked with three golden flaky butter croissants, realistic',
    'pastries': 'a glass cake dome on a white ceramic stand with golden croissants and pastries inside, realistic',
}


def req(method, path, body=None):
    r = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                               headers={'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json', 'User-Agent': UA})
    with urllib.request.urlopen(r, timeout=60) as f:
        return json.load(f)


def fetch(url, dst):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=120) as f, open(dst, 'wb') as o:
        o.write(f.read())


def make(spec, outdir):
    # 'name' submits a new task; 'name=TASK_ID' resumes one that was already submitted
    name, _, tid = spec.partition('=')
    if tid:
        return poll(name, tid, outdir)
    try:
        tid = submit({'type': 'text_to_model', 'prompt': PROMPTS[name], 'texture': True, 'pbr': True, 'face_limit': 40000 if name in RIG else 30000, 'texture_quality': 'detailed' if name in RIG else 'standard'})
        return poll(name, tid, outdir)
    except Exception as e:  # noqa: BLE001 - report and carry on with the other models
        return name, f'error: {e}'


RIG = {'ella'}  # characters: rigged with Tripo's biped skeleton after generation


def wait(tid):
    for _ in range(360):
        time.sleep(5)
        d = req('GET', f'/task/{tid}')['data']
        if d['status'] in ('success', 'failed', 'cancelled', 'banned', 'expired', 'unknown'):
            return d
    return {'status': 'timeout'}


def submit(body):
    t = req('POST', '/task', body)
    if t.get('code') != 0:
        raise RuntimeError(f'submit failed: {t}')
    return t['data']['task_id']


def poll(name, tid, outdir):
    d = wait(tid)
    if d['status'] != 'success':
        return name, f'{d["status"]} ({tid})'
    if name in RIG:
        # the raw model too, for reference
        out = d.get('output', {})
        u = out.get('pbr_model') or out.get('model')
        fetch(u['url'] if isinstance(u, dict) else u, os.path.join(outdir, f'{name}_static.glb'))
        chk = wait(submit({'type': 'animate_prerigcheck', 'original_model_task_id': tid}))
        if chk['status'] != 'success' or not chk.get('output', {}).get('riggable', True):
            return name, f'not riggable: {chk.get("output")} ({tid})'
        rid = submit({'type': 'animate_rig', 'original_model_task_id': tid, 'out_format': 'glb', 'rig_type': chk['output'].get('rig_type', 'biped'), 'spec': 'tripo'})
        d = wait(rid)
        if d['status'] != 'success':
            return name, f'rig {d["status"]} ({rid})'
        tid = rid
    out = d.get('output', {})
    url = out.get('pbr_model') or out.get('model') or out.get('base_model')
    url = url['url'] if isinstance(url, dict) else url
    dst = os.path.join(outdir, f'{name}.glb')
    fetch(url, dst)
    prev = out.get('rendered_image')
    if prev:
        fetch(prev['url'] if isinstance(prev, dict) else prev, os.path.join(outdir, f'{name}_preview.webp'))
    return name, f'ok {os.path.getsize(dst) // 1024} KB ({tid})'


if __name__ == '__main__':
    outdir = sys.argv[1]
    names = sys.argv[2:] or list(PROMPTS)
    os.makedirs(outdir, exist_ok=True)
    with ThreadPoolExecutor(len(names)) as ex:
        for name, msg in ex.map(lambda n: make(n, outdir), names):
            print(f'{name}: {msg}', flush=True)
    print('balance', req('GET', '/user/balance')['data'])
