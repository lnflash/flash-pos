"""Render Pixel's four flower stops from the native Live Activity artwork."""
from pathlib import Path
import math
from PIL import Image

root = Path(__file__).resolve().parents[2]
art = root / 'ios/PaymentFlightWidget/Art'
res = root / 'android/app/src/main/res'
bitmaps = res / 'drawable-nodpi'
def load(name):
    return Image.open(art / (name + '.png')).convert('RGBA')
def swing(layer, degrees, shoulder, phase):
    angle = degrees * (1 - math.cos(2 * math.pi * phase)) / 2
    pivot = (layer.width * shoulder[0], layer.height * shoulder[1])
    return layer.rotate(angle, Image.Resampling.BICUBIC, center=pivot)
far, body, near = map(load, ['flightFarWing', 'flightTorso', 'flightWing'])
for stage in range(4):
    flower = load('flower' + str(stage)).resize((105,105),Image.Resampling.LANCZOS)
    bare = Image.new('RGBA',(214,180))
    bare.alpha_composite(flower,(103,67))
    bare.save(bitmaps / f'flight_flower_{stage}.png')
    poses = []
    for i in range(8):
        phase=i/8
        bird=swing(far,61,(.467,.521),max(0,phase-.024/.205))
        bird.alpha_composite(body)
        bird.alpha_composite(swing(near,72,(.457,.529),phase))
        cell=bare.copy()
        cell.alpha_composite(bird.resize((183,164),Image.Resampling.LANCZOS),(0,0))
        poses.append(cell)
    poses[0].save(bitmaps / f'flight_perch_{stage}.png')
    sequence=poses*8+[poses[0]]
    sequence[0].save(bitmaps / f'flight_flap_{stage}.webp',save_all=True,append_images=sequence[1:],
                     duration=([26]*5+[25]*3)*8+[50],loop=1,lossless=True,method=3)
