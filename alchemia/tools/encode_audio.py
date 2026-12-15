# Trims, normalizes and encodes the game's sounds. Sources are CC0 packs from OpenGameArt (see CREDITS.txt).
import subprocess, numpy as np, sys, os
SRC = sys.argv[1]; OUT = sys.argv[2]
def find(name):
    for root, _, files in os.walk(SRC):
        if name in files: return os.path.join(root, name)
    raise SystemExit("missing " + name)
SFX = {  # id: (file, max seconds, target rms dB)
 "click": ("interface1.wav", .3, -16), "tab": ("paper_02.ogg", .35, -21), "pick": ("bottle.wav", .45, -18),
 "plop": ("splash_06.ogg", .45, -18), "stir": ("bubble3.wav", .7, -19), "grind": ("stones_04.ogg", .45, -17),
 "distill": ("bubble_01.ogg", .7, -18), "fire": ("spell_fire_07.ogg", .8, -17), "water": ("splash_04.ogg", .9, -18),
 "earth": ("stones_03.ogg", .9, -17), "air": ("spell_02.ogg", .6, -18), "light": ("glass_01.ogg", .4, -19),
 "shadow": ("shade12.wav", 1.2, -18), "life": ("magic1.wav", .8, -18), "metal": ("item_gem_04.ogg", .6, -18),
 "discover": ("bell_03.ogg", 1.5, -18), "fail": ("slime_04.ogg", .45, -17), "boom": ("explosion.ogg", .55, -16),
 "coin": ("item_coins_03.ogg", .5, -19), "buy": ("coin.wav", .6, -19), "wrong": ("wooden_01.ogg", .35, -18),
 "door": ("bell_01.ogg", 1.1, -20), "angry": ("slam_03.ogg", .5, -18), "warn": ("bell_02.ogg", .5, -22),
 "book": ("book_01.ogg", .7, -18), "next": ("book_02.ogg", .7, -20), "unlock": ("key_open_01.ogg", .4, -18),
 "pluck": ("cloth.wav", .35, -18), "tap": ("metal-small2.wav", .25, -19), "sting": ("bite-small.wav", .35, -18),
 "rare": ("item_gem_01.ogg", .35, -17),
}
MUSIC = {  # id: (file, max seconds or 0, fade-out seconds)
 "title": ("Lament_for_a_Warriors_Soul_REUPLOAD.mp3", 0, 0), "work": ("Loop_The_Old_Tower_Inn.wav", 0, 0),
 "market": ("Loop_Market_Day_0.mp3", 0, 0), "gather": ("Exploration_0.mp3", 150, 4),
 "gather_dark": ("GameMusic_ForestTheme_24_0.mp3", 0, 0), "evening": ("mossy_grotto.mp3", 0, 0),
 "ending": ("harvestseason_2.mp3", 150, 5), "clear_j": ("victory_0.mp3", 7, 1.5), "fail_j": ("defeat_0.mp3", 8, 2),
 "brew": ("loop_bubbles_02.ogg", 0, 0)}
def dec(f, ch=1):
    raw = subprocess.run(["ffmpeg","-nostdin","-v","error","-i",f,"-ac",str(ch),"-ar","44100","-f","f32le","-"],capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, ch).copy()
def enc(x, out, ch, br):
    subprocess.run(["ffmpeg","-nostdin","-v","error","-y","-f","f32le","-ar","44100","-ac",str(ch),"-i","-","-b:a",br,"-ac",str(ch),out],input=x.astype(np.float32).tobytes(),check=True)
for k,(f,mx,rms) in SFX.items():
    x = dec(find(f))[:,0]
    a = np.abs(x); th = a.max()*0.02; i0 = max(0, np.argmax(a>th)-40)
    x = x[i0:i0+int(mx*44100)]
    fo = min(len(x), int(0.04*44100)); x[-fo:] *= np.linspace(1,0,fo)
    r = 20*np.log10(np.sqrt(np.mean(x**2))+1e-9); g = 10**((rms-r)/20)
    pk = np.abs(x).max()*g
    if pk > 0.89: g *= 0.89/pk
    enc(x*g, f"{OUT}/{k}.mp3", 1, "64k")
for k,(f,mx,fade) in MUSIC.items():
    x = dec(find(f), 2)
    if mx: x = x[:int(mx*44100)]
    if fade: n = int(fade*44100); x[-n:] *= np.linspace(1,0,n)[:,None]
    r = 20*np.log10(np.sqrt(np.mean(x**2))+1e-9); tgt = -30 if k=="brew" else -19
    g = 10**((tgt-r)/20); pk = np.abs(x).max()*g
    if pk > 0.89: g *= 0.89/pk
    if k == "brew": enc((x*g).mean(axis=1,keepdims=True), f"{OUT}/{k}.mp3", 1, "64k")
    else: enc(x*g, f"{OUT}/{k}.mp3", 2, "80k")
print("done")
