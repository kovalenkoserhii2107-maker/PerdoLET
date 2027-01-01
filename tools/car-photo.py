#!/usr/bin/env python3
"""Cuts the car out of a studio photo on white and repaints it in the factory colours.

    pip install opencv-python-headless numpy
    tools/car-photo.py photo.jpg     # 874x593, writes art/res/drawable-nodpi/car_<colour>.webp

All outlines are in pixels of that photo.
"""
import sys
from pathlib import Path
import cv2
import numpy as np

CAR = [(112,91),(119,83),(126,78),(150,70),(190,63),(230,59),(272,60),(330,60),(400,61),(450,64),(485,69),(505,76),(525,87),(550,105),(575,126),(600,148),(612,150),(630,153),(638,160),(640,171),(637,179),(648,182),
       (680,189),(710,198),(740,209),(760,221),(773,234),(782,246),(784,258),(792,268),(802,276),(811,292),(814,318),(818,338),(815,360),(812,380),(811,392),(808,406),(785,408),(763,410),(757,419),(750,434),(738,446),(725,452),(700,455),(675,452),(655,440),(642,428),
       (600,431),(560,434),(530,437),(480,438),(440,441),(432,458),(417,474),(395,483),(368,483),(348,476),(332,460),(320,436),(313,410),(312,398),(300,398),(260,388),(200,372),(156,357),(154,370),(148,387),(138,396),(108,397),(90,388),(78,370),(70,345),(67,322),
       (60,318),(52,308),(47,290),(45,265),(45,240),(47,232),(51,224),(50,190),(51,174),(57,164),(66,161),(71,158),(76,145),(84,128),(97,108)]
SIDE_GLASS = [(94,140),(95,145),(100,149),(130,156),(160,164),(205,172),(219,177),(225,183),(235,188),(255,190),(270,187),(285,191),(294,195),(300,195),(304,190),(304,180),(300,160),(292,142),(284,125),(276,108),(268,97),(258,90),(245,84),(228,81),(205,80),(180,80),(157,81),(150,85),(130,89),(121,93),(110,108),(100,125)]
MIRROR = [(219,175),(220,163),(225,155),(235,149),(255,146),(270,149),(280,157),(283,168),(281,179),(278,181),(240,179)]
MIRROR_LAMP = [(221,165),(246,169),(249,174),(244,175),(221,170)]
WINDSCREEN = [(287,83),(300,83),(522,83),(545,101),(575,126),(600,148),(625,178),(642,183),(500,184),(345,183),(335,181),(328,175),(320,160),(310,138),(300,114),(292,94)]
TAIL_LAMP = [(50,194),(49,172),(57,161),(68,160),(67,174),(58,180)]
REAR_WHEEL = [(66,322),(64,290),(65,262),(72,246),(82,239),(95,240),(107,251),(118,274),(125,305),(128,338),(130,349),(156,357),(160,402),(60,402)]
FRONT_WHEEL = [(304,378),(303,342),(306,320),(309,305),(315,293),(325,283),(340,279),(355,282),(372,292),(388,312),(400,345),(408,375),(411,400),(415,425),(420,434),(440,435),(503,432),(503,500),(300,500),(312,399),(310,382)]
FRONT = [(418,239),(436,245),(472,249.5),(520,254),(580,256),(650,256),(720,252),(765,250),(782,243),(786,255),(793,270),(803,280),(808,300),(811,320),(811,385),(820,395),(820,410),(760,412),(760,480),(503,480),(503,431),(520,406),(505,409),(432,402),(445,385),(460,369),(475,361),(500,361),(540,366),(546,350),(551,335),(553,319),(559,333),(578,332),(582,318),(576,303),(555,298),(520,291),(470,281),(441,274),(430,260)]
RAIL = [(117,86),(126,77.5),(150,69.5),(190,62.5),(230,58.5),(273,60),(270,63.5),(230,63),(190,67),(150,74.5),(126,83)]
SILL = [(139,333.5),(288,374.5),(287,380),(270,379),(141,338.5)]
# Colour, how deep the shading goes, how strongly the sky shows in the lacquer.
PAINTS = {'white': None, 'silver': ((190, 193, 197), 1.25, .22), 'gray': ((101, 106, 113), 1.5, .30), 'black': ((38, 25, 31), 1.8, .34), 'brown': ((75, 69.5, 67.5), 1.8, .30), 'red': ((170, 16, 26), 1.5, .26)}
K, X0, Y0, X1, Y1 = 1.6, 36, 46, 834, 530


def main(photo: str) -> None:
    src = cv2.imread(photo)
    assert src is not None and src.shape[:2] == (593, 874), 'another photo needs its own outlines'
    src[50:180, 745:] = 255  # a button of the picture viewer
    size = (round((X1 - X0) * K), round((Y1 - Y0) * K))
    im = cv2.resize(src[Y0:Y1, X0:X1], size, interpolation=cv2.INTER_LANCZOS4).astype(np.float32)

    def area(*shapes, blur=1.2):
        m = np.zeros((size[1] * 4, size[0] * 4), np.uint8)
        for s in shapes:
            cv2.fillPoly(m, [np.round((np.array(s, np.float32) + .5 - (X0, Y0)) * K * 4).astype(np.int32)], 255, cv2.LINE_AA)
        m = cv2.resize(m, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        return cv2.GaussianBlur(m, (0, 0), blur)

    car = area(CAR, blur=.9)
    paint = car * (1 - area(SIDE_GLASS, WINDSCREEN, TAIL_LAMP, REAR_WHEEL, FRONT_WHEEL, FRONT, RAIL))
    paint = np.maximum(paint, area(MIRROR) * (1 - area(MIRROR_LAMP)))
    light = im.min(axis=2)
    rows = (np.arange(size[1]) / K + Y0)[:, None]
    # Around the tyres the outline follows the rubber, or white paper would glow on a dark screen.
    cols = np.arange(size[0]) / K + X0
    low = ((rows > 352) & (cols < 158)) | ((rows > 412) & (cols > 600)) | ((rows > 440) & (cols > 310) & (cols < 440))
    rim = cv2.erode((area(CAR, blur=.1) > .5).astype(np.uint8), np.ones((9, 9), np.uint8)) == 0
    car = np.where(low & rim, car * np.clip((150 - light) / 90, 0, 1), car)
    # What is darker than the white paper outside the car is its shadow: black that lets the page through.
    shadow = np.clip((250 - light) / 250, 0, 1)
    shadow = np.where(rows > 345, shadow, 0) * .8
    alpha = car + (1 - car) * shadow
    out = Path(__file__).resolve().parent.parent / 'art' / 'res' / 'drawable-nodpi'
    out.mkdir(parents=True, exist_ok=True)
    for name, p in PAINTS.items():
        rgb = im.copy()
        if p:
            tone, depth, sky = p
            s = light / 232
            body = np.array(tone[::-1], np.float32) * (np.clip(s, 0, 1.08) ** depth)[..., None]
            body += 255 * sky * (np.clip((light - 205) / 50, 0, 1) ** 1.6)[..., None]
            rgb = rgb * (1 - paint[..., None]) + np.clip(body, 0, 255) * paint[..., None]
            if name == 'brown':  # the car this app is made for has a chrome strip there
                sill = area(SILL, blur=.7)[..., None]
                rgb = rgb * (1 - sill) + np.array((214, 211, 208), np.float32) * sill
        rgb = rgb * (car / np.maximum(alpha, 1e-3))[..., None]
        bgra = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).round().astype(np.uint8)
        cv2.imwrite(str(out / f'car_{name}.webp'), bgra, [cv2.IMWRITE_WEBP_QUALITY, 84])


main(sys.argv[1])
