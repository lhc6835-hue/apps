# Trims, normalizes and encodes the game's sounds. Sources are CC0 packs from OpenGameArt (see CREDITS.txt).
import subprocess, numpy as np, sys, os
SRC = sys.argv[1]; OUT = sys.argv[2]
J = "sfx512/The Essential Retro Video Game Sound Effects Collection [512 sounds] By Juhani Junkala/"
def find(name):
    for root, _, files in os.walk(SRC):
        if name in files: return os.path.join(root, name)
    raise SystemExit("missing " + name)
SFX = {  # id: (file, max seconds, target rms dB)
 "click": ("interface1.wav", .3, -16), "tab": ("sfx_menu_move4.wav", .2, -20), "pick": ("bottle.wav", .45, -18),
 "plop": ("splash_06.ogg", .45, -18), "stir": ("bubble3.wav", .7, -19), "grind": ("stones_04.ogg", .45, -17),
 "distill": ("bubble_01.ogg", .7, -18), "fire": ("spell_fire_07.ogg", .8, -17), "water": ("splash_04.ogg", .9, -18),
 "earth": ("stones_03.ogg", .9, -17), "air": ("spell_02.ogg", .6, -18), "light": ("sfx_sounds_powerup9.wav", .65, -19),
 "shadow": ("shade12.wav", 1.2, -18), "life": ("magic1.wav", .8, -18), "metal": ("item_gem_04.ogg", .6, -18),
 "discover": ("sfx_sounds_fanfare1.wav", .6, -18), "fail": ("slime_04.ogg", .45, -17), "boom": ("sfx_exp_short_soft1.wav", .5, -17),
 "coin": ("sfx_coin_cluster3.wav", .5, -18), "buy": ("coin.wav", .6, -19), "wrong": ("sfx_sounds_error13.wav", .4, -19),
 "door": ("door.wav", .95, -18), "angry": ("sfx_sounds_negative2.wav", .75, -19), "warn": ("sfx_lowhealth_alarmloop6.wav", .3, -19),
 "book": ("book_01.ogg", .7, -18), "next": ("sfx_menu_select2.wav", .3, -19), "unlock": ("sfx_sounds_powerup18.wav", .7, -19),
 "pluck": ("cloth.wav", .35, -18), "tap": ("metal-small2.wav", .25, -19), "sting": ("sfx_sounds_damage3.wav", .3, -18),
 "rare": ("item_gem_01.ogg", .35, -17), "step": ("sfx_movement_footsteps1a.wav", .3, -22),
}
MUSIC = {"title": "Magic Town_0.mp3", "work": "cozy_puzzle_in-game_2_bpm90.mp3", "market": "Item Shop_0.mp3", "gather": "cozy_puzzle_in-game_1_bpm118.mp3",
 "clear_j": "Cozy Puzzle Clear (Jingle).mp3", "clear": "Cozy Puzzle Clear (Loop)_BPM85.mp3",
 "fail_j": "Cozy Puzzle Failure (Jingle).mp3", "fail_l": "Cozy Puzzle Failure (Loop)_BPM80.mp3", "brew": "loop_bubbles_02.ogg"}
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
for k,f in MUSIC.items():
    x = dec(find(f), 2)
    r = 20*np.log10(np.sqrt(np.mean(x**2))+1e-9); tgt = -30 if k=="brew" else -19
    g = 10**((tgt-r)/20); pk = np.abs(x).max()*g
    if pk > 0.89: g *= 0.89/pk
    if k == "brew": enc((x*g).mean(axis=1,keepdims=True), f"{OUT}/{k}.mp3", 1, "64k")
    else: enc(x*g, f"{OUT}/{k}.mp3", 2, "80k")
print("done")
