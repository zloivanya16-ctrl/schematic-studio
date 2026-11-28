"""Build a portable HTML from a Java 1.21.11 client, Pixel Perfection and a demo schematic."""
import argparse
import base64
import gzip
import html
import io
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile
from PIL import Image

ROOT = Path(__file__).resolve().parent
args = argparse.ArgumentParser()
args.add_argument("--client", type=Path, required=True)
args.add_argument("--pack", type=Path, required=True)
args.add_argument("--faithful", type=Path, required=True,
                  help="Faithful-Resource-Pack/Faithful-32x-Java, branch 1.21.11")
args.add_argument("--registry", type=Path, required=True,
                  help="blocks/data.json from misode/mcmeta tag 1.21.11-summary")
args.add_argument("--snapshot-client", type=Path, required=True, help="Java 26.4 Snapshot 1 client JAR")
args.add_argument("--snapshot-registry", type=Path, required=True, help="blocks/data.json from 26.4-snapshot-1-summary")
args.add_argument("--snapshot-faithful", type=Path, required=True, help="Faithful 32x Java 26.2 for sulfur spikes")
args.add_argument("--check-sample", type=Path, action="append", default=[])
args.add_argument("--demo", type=Path, required=True)
cfg = args.parse_args()

def encoded(data):
    return base64.b64encode(data).decode("ascii")

def compact(data):
    return json.dumps(data, ensure_ascii=True, separators=(",", ":"))

# Pixel Perfection uses a custom 3D head for pitcher plants. Its item sprite
# depicts the same flower and fits the crossed planes of the vanilla model.
PACK_ALTERNATIVES = {
    "block/pitcher_crop_top_stage_4": "item/pitcher_plant",
    "entity/banner_base": "entity/banner/base",
    "block/quartz_pillar": "block/quartz_pillar_side",
    "block/purpur_pillar": "block/purpur_pillar_side",
    "block/poplar_sign": "block/sign_poplar",
    "block/shelf_mushroom_particle": "block/shelf_mushroom_stage0",
    **{f"entity/copper_golem/{age}_copper_golem": f"entity/copper_golem/copper_golem_{age}"
       for age in ("exposed", "weathered", "oxidized")},
}

SPECIAL_SHEETS = {
    "entity/conduit/base", "entity/creeper/creeper", "entity/enderdragon/dragon",
    "entity/piglin/piglin", "entity/player/wide/steve", "entity/skeleton/skeleton",
    "entity/skeleton/wither_skeleton", "entity/zombie/zombie", "environment/end_sky",
    "entity/copper_golem/copper_golem",
    *[f"entity/copper_golem/{age}_copper_golem" for age in ("exposed","weathered","oxidized")],
}
registry = json.loads(cfg.registry.read_text(encoding="utf-8"))
supplements = []
snapshot_supplements = []

def add_snapshot_blocks(snapshot, states, models, registry):
    """Keep the base game's models stable; import the model tree for each additional block ID."""
    sprites = set()
    def import_model(identifier):
        key = identifier.removeprefix("minecraft:").removeprefix("block/")
        local = "snapshot/" + key
        if local not in models:
            model = json.loads(snapshot.read(f"assets/minecraft/models/block/{key}.json"))
            if "parent" in model:
                model["parent"] = import_model(model["parent"])
            for ref in model.get("textures", {}).values():
                sprite = ref if isinstance(ref, str) else ref["sprite"]
                if not sprite.startswith("#"):
                    sprites.add(sprite.removeprefix("minecraft:"))
            models[local] = model
        return "minecraft:block/" + local

    extra = json.loads(cfg.snapshot_registry.read_text(encoding="utf-8"))
    for key in sorted(extra.keys() - registry.keys()):
        definition = json.loads(snapshot.read(f"assets/minecraft/blockstates/{key}.json"))
        choices = list(definition.get("variants", {}).values())
        choices.extend(part["apply"] for part in definition.get("multipart", []))
        for choice in choices:
            for variant in choice if isinstance(choice, list) else [choice]:
                variant["model"] = import_model(variant["model"])
        states[key] = definition
        registry[key] = extra[key]
    return sprites

with zipfile.ZipFile(cfg.client) as client, zipfile.ZipFile(cfg.snapshot_client) as snapshot:
    def definitions(folder):
        prefix = "assets/minecraft/" + folder + "/"
        return {name[len(prefix):-5]: json.loads(client.read(name)) for name in client.namelist()
                if name.startswith(prefix) and name.endswith(".json")}
    states = definitions("blockstates")
    models = definitions("models/block")
    snapshot_sprites = add_snapshot_blocks(snapshot, states, models, registry)
    base = "assets/minecraft/textures/"
    paths = sorted(snapshot_sprites | SPECIAL_SHEETS | {n[len(base):-4] for n in client.namelist() if n.startswith(base)
                   and n.endswith(".png") and n[len(base):].startswith(("block/", "entity/chest/", "entity/signs/",
                   "entity/shulker/", "entity/bed/", "entity/banner/", "entity/banner_base.png", "entity/decorated_pot/", "entity/bell/"))})
    rects = {}
    tiles = []
    x = y = row = 0
    width = 1024
    missing = Image.new("RGBA", (16,16), "#d855c2")
    for i in range(16):
        for j in range(16):
            if (i//8) == (j//8): missing.putpixel((i,j),(57,38,67,255))
    for key in ["missing"] + paths:
        reference = None
        if key != "missing":
            source = client if base+key+".png" in client.NameToInfo else snapshot
            with Image.open(io.BytesIO(source.read(base+key+".png"))) as ref:
                reference = ref.convert("RGBA")
        texture = cfg.pack / base / (key + ".png")
        if not texture.is_file() and key in PACK_ALTERNATIVES:
            texture = cfg.pack / base / (PACK_ALTERNATIVES[key] + ".png")
            if not texture.is_file():
                raise FileNotFoundError(texture)
        block = key.startswith("block/")
        tile = missing if key == "missing" else None
        if not texture.is_file() and key != "missing":
            texture = cfg.faithful / base / (key + ".png")
            if texture.is_file():
                supplements.append(key)
            elif key in snapshot_sprites and (cfg.snapshot_faithful / base / (key+".png")).is_file():
                texture = cfg.snapshot_faithful / base / (key+".png")
                snapshot_supplements.append(key)
            elif key in ("block/redstone_dust_overlay", "block/lightning_rod_on"):
                # Both reference masks are uniform. Preserve their exact alpha.
                with Image.open(io.BytesIO(client.read(base+key+".png"))) as mask:
                    rgba = mask.convert("RGBA")
                    if any(lo != hi for lo,hi in rgba.getextrema()):
                        raise ValueError(f"Expected a uniform mask: {key}")
                    tile = Image.new("RGBA", rgba.size, rgba.getpixel((0,0)))
            else:
                raise FileNotFoundError(f"No artwork for {key}")
        if texture.is_file():
            with Image.open(texture) as src:
                tile = src.convert("RGBA")
                if block and tile.height >= tile.width:
                    tile = tile.crop((0,0,tile.width,tile.width))
        if block and reference.height >= reference.width:
            reference = reference.crop((0,0,reference.width,reference.width))
        if reference is not None and reference.getbbox() and not tile.getbbox():
            with Image.open(cfg.faithful / base / (key+".png")) as replacement:
                tile = replacement.convert("RGBA")
                if block and tile.height >= tile.width:
                    tile = tile.crop((0,0,tile.width,tile.width))
            if key not in supplements:
                supplements.append(key)
        if key == "missing":
            size = (16,16)
        else:
            size = reference.size
        tile = tile.resize(size, Image.Resampling.NEAREST)
        if reference is not None and reference.getbbox() and not tile.getbbox():
            raise ValueError(f"Empty texture for visible sprite: {key}")
        if key != "missing" and tile.tobytes() == missing.resize(size, Image.Resampling.NEAREST).tobytes():
            raise ValueError(f"Checkerboard image supplied as artwork: {key}")
        w,h = tile.size
        if x+w+16>width: x=0; y+=row; row=0
        rects[key]=[x+8,y+8,w,h]
        tiles.append((x+8,y+8,tile))
        x+=w+16
        row=max(row,h+16)
    height=1<<(y+row-1).bit_length()
    atlas=Image.new("RGBA",(width,height))
    for x,y,tile in tiles:
        atlas.paste(tile,(x,y))
        w,h=tile.size
        for pad in range(1,9):
            atlas.paste(tile.crop((0,0,w,1)),(x,y-pad))
            atlas.paste(tile.crop((0,h-1,w,h)),(x,y+h+pad-1))
            atlas.paste(tile.crop((0,0,1,h)),(x-pad,y))
            atlas.paste(tile.crop((w-1,0,w,h)),(x+w+pad-1,y))
        for dx, sx in [(-8,0),(w,w-1)]:
            for dy, sy in [(-8,0),(h,h-1)]:
                atlas.paste(tile.getpixel((sx,sy)),(x+dx,y+dy,x+dx+8,y+dy+8))
    png=io.BytesIO()
    atlas.save(png,format="PNG")
    with Image.open(io.BytesIO(png.getvalue())) as saved:
        for x,y,tile in tiles:
            if saved.crop((x,y,x+tile.width,y+tile.height)).tobytes() != tile.tobytes():
                raise ValueError(f"Atlas tile mismatch at {x},{y}")

def license_text():
    licenses = []
    for name in ("three","deepslate","fflate","gl-matrix","pako"):
        lib=ROOT/"node_modules"/name
        for path in sorted(lib.glob("LICENSE*"))[:1]:
            licenses.append(name+"\n"+path.read_text(encoding="utf-8"))
    licenses.append("Faithful 32x Java 1.21.11 — https://faithfulpack.net\n"
                    "Supplemental textures in this atlas (resampled):\n"+"\n".join(supplements))
    licenses.append("Faithful 32x Java 26.2 — https://faithfulpack.net\n"+"\n".join(snapshot_supplements))
    return "\n\n".join(licenses+[p.read_text(encoding="utf-8") for p in
        (cfg.pack/"ATTRIBUTION.md",cfg.pack/"PIXEL-PERFECTION-CE-LICENSE.md",cfg.faithful/"LICENSE.txt")])

with tempfile.TemporaryDirectory() as temp:
    out=Path(temp)/"app.js"
    subprocess.run(["node",
        str(ROOT/"node_modules"/"esbuild"/"bin"/"esbuild"),str(ROOT/"app.js"),"--bundle","--minify",
        "--format=iife","--legal-comments=inline","--outfile="+str(out)],check=True)
    template=(ROOT/"viewer.html").read_text(encoding="utf-8")
    replacements={"__APP__":out.read_text(encoding="utf-8").replace("</script","<\\/script"),
        "__VERSION__":json.loads((ROOT/"desktop/package.json").read_text(encoding="utf-8"))["version"],
        "__DATA__":encoded(gzip.compress(compact([states,models,rects,width,height,registry]).encode(),mtime=0)),
        "__ATLAS__":encoded(png.getvalue()), "__LICENSES__":html.escape(license_text()),
        "__DEMO__":compact({"name":cfg.demo.name,"bytes":encoded(cfg.demo.read_bytes())}).replace("<",r"\u003c")}
    for k,v in replacements.items(): template=template.replace(k,v)
    candidate = Path(temp)/"viewer.html"
    candidate.write_text(template,encoding="utf-8")
    subprocess.run(["node",str(ROOT/"check-textures.mjs"),str(candidate),*cfg.check_sample],check=True)
    (ROOT/"Просмотрщик.html").write_text(template,encoding="utf-8")
    print(f"Verified {len(tiles)-1} atlas sprites, including {len(supplements)+len(snapshot_supplements)} from Faithful 32x.")

