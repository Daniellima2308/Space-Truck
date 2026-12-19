"""Gera ícones e splash do Android a partir do ícone oficial.

Os PNGs não vivem no repositório (o push pelo conector do GitHub só
grava texto, mesmo motivo das animações do Bino em base64): o CI roda
este script antes do Gradle. Localmente: `python3 scripts/generate-android-icons.py`
(requer Pillow).
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public/branding/space-truck/icone/space-truck-icone-app-neon.png"
RES = ROOT / "android/app/src/main/res"
BG = (11, 16, 32, 255)  # fundo escuro do ícone oficial


def main() -> None:
    src = Image.open(SRC).convert("RGBA")

    for density, size in {
        "mdpi": 48,
        "hdpi": 72,
        "xhdpi": 96,
        "xxhdpi": 144,
        "xxxhdpi": 192,
    }.items():
        folder = RES / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        icon = src.resize((size, size), Image.LANCZOS)
        icon.save(folder / "ic_launcher.png")

        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size, size), fill=255)
        round_icon = icon.copy()
        round_icon.putalpha(mask)
        round_icon.save(folder / "ic_launcher_round.png")

        # Foreground do ícone adaptativo (108dp), arte na zona segura.
        fg_size = int(size * 108 / 48)
        foreground = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
        inner = src.resize((int(fg_size * 0.78), int(fg_size * 0.78)), Image.LANCZOS)
        foreground.alpha_composite(
            inner, ((fg_size - inner.width) // 2, (fg_size - inner.height) // 2)
        )
        foreground.save(folder / "ic_launcher_foreground.png")

    splash_sizes = {
        "drawable": (480, 320),
        "drawable-land-mdpi": (480, 320),
        "drawable-land-hdpi": (800, 480),
        "drawable-land-xhdpi": (1280, 720),
        "drawable-land-xxhdpi": (1600, 960),
        "drawable-land-xxxhdpi": (1920, 1280),
        "drawable-port-mdpi": (320, 480),
        "drawable-port-hdpi": (480, 800),
        "drawable-port-xhdpi": (720, 1280),
        "drawable-port-xxhdpi": (960, 1600),
        "drawable-port-xxxhdpi": (1280, 1920),
    }
    for folder_name, (width, height) in splash_sizes.items():
        folder = RES / folder_name
        folder.mkdir(parents=True, exist_ok=True)
        splash = Image.new("RGBA", (width, height), BG)
        side = int(min(width, height) * 0.55)
        art = src.resize((side, side), Image.LANCZOS)
        splash.alpha_composite(art, ((width - side) // 2, (height - side) // 2))
        splash.save(folder / "splash.png")

    print("Ícones e splash gerados.")


if __name__ == "__main__":
    main()
