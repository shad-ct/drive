#!/usr/bin/env python3
"""Cherry-pick lightweight Kenney .glb assets + per-kit Textures/colormap.png
from kenney-assets/*.zip (or raw-assets/) into client/public/assets/.
"""

import os
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZIP_DIR = ROOT / "kenney-assets"
RAW_DIR = ROOT / "raw-assets"
OUT_DIR = ROOT / "client" / "public" / "assets"

ASSET_PLAN: dict[str, list[tuple[str, str]]] = {
    "car-kit": [
        ("sedan.glb", "vehicles/car-kit/sedan.glb"),
        ("sedan-sports.glb", "vehicles/car-kit/sedan-sports.glb"),
        ("hatchback-sports.glb", "vehicles/car-kit/hatchback-sports.glb"),
        ("van.glb", "vehicles/car-kit/van.glb"),
        ("truck.glb", "vehicles/car-kit/truck.glb"),
        ("suv-luxury.glb", "vehicles/car-kit/suv-luxury.glb"),
        ("taxi.glb", "vehicles/car-kit/taxi.glb"),
        ("race-future.glb", "vehicles/car-kit/race-future.glb"),
    ],
    "toy-car-kit": [
        ("vehicle-racer.glb", "vehicles/toy-car-kit/vehicle-racer.glb"),
        ("vehicle-vintage-racer.glb", "vehicles/toy-car-kit/vehicle-vintage-racer.glb"),
        ("vehicle-speedster.glb", "vehicles/toy-car-kit/vehicle-speedster.glb"),
    ],
    "racing-kit": [
        ("lightPostLarge.glb", "road/racing-kit/lightPostLarge.glb"),
        ("lightPostModern.glb", "road/racing-kit/lightPostModern.glb"),
        ("barrierRed.glb", "road/racing-kit/barrierRed.glb"),
        ("barrierWhite.glb", "road/racing-kit/barrierWhite.glb"),
        ("overheadLights.glb", "road/racing-kit/overheadLights.glb"),
        ("billboard.glb", "road/racing-kit/billboard.glb"),
        ("grandStand.glb", "biomes/speedway/racing-kit/grandStand.glb"),
        ("grandStandCovered.glb", "biomes/speedway/racing-kit/grandStandCovered.glb"),
        ("bannerTowerRed.glb", "biomes/speedway/racing-kit/bannerTowerRed.glb"),
        ("bannerTowerGreen.glb", "biomes/speedway/racing-kit/bannerTowerGreen.glb"),
        ("pitsGarage.glb", "biomes/speedway/racing-kit/pitsGarage.glb"),
        ("flagCheckers.glb", "biomes/speedway/racing-kit/flagCheckers.glb"),
        ("tent.glb", "biomes/speedway/racing-kit/tent.glb"),
    ],
    "holiday-kit": [
        ("tree-snow-a.glb", "biomes/snow/holiday-kit/tree-snow-a.glb"),
        ("tree-snow-b.glb", "biomes/snow/holiday-kit/tree-snow-b.glb"),
        ("tree-decorated-snow.glb", "biomes/snow/holiday-kit/tree-decorated-snow.glb"),
        ("snowman.glb", "biomes/snow/holiday-kit/snowman.glb"),
        ("lantern.glb", "biomes/snow/holiday-kit/lantern.glb"),
        ("rocks-large.glb", "biomes/snow/holiday-kit/rocks-large.glb"),
        ("snow-pile.glb", "biomes/snow/holiday-kit/snow-pile.glb"),
        ("cabin-wall.glb", "biomes/snow/holiday-kit/cabin-wall.glb"),
        ("cabin-roof-snow.glb", "biomes/snow/holiday-kit/cabin-roof-snow.glb"),
        ("candy-cane-red.glb", "biomes/snow/holiday-kit/candy-cane-red.glb"),
        ("reindeer.glb", "biomes/snow/holiday-kit/reindeer.glb"),
        ("sled.glb", "biomes/snow/holiday-kit/sled.glb"),
    ],
    "nature-kit": [
        # Pine Forest
        ("tree_pineTallA.glb", "biomes/forest/nature-kit/tree_pineTallA.glb"),
        ("tree_pineTallB.glb", "biomes/forest/nature-kit/tree_pineTallB.glb"),
        ("tree_pineDefaultA.glb", "biomes/forest/nature-kit/tree_pineDefaultA.glb"),
        ("tree_oak.glb", "biomes/forest/nature-kit/tree_oak.glb"),
        ("rock_largeA.glb", "biomes/forest/nature-kit/rock_largeA.glb"),
        ("rock_tallA.glb", "biomes/forest/nature-kit/rock_tallA.glb"),
        ("log_stack.glb", "biomes/forest/nature-kit/log_stack.glb"),
        ("tent_detailedClosed.glb", "biomes/forest/nature-kit/tent_detailedClosed.glb"),
        ("campfire_stones.glb", "biomes/forest/nature-kit/campfire_stones.glb"),
        ("plant_bushLarge.glb", "biomes/forest/nature-kit/plant_bushLarge.glb"),
        # Golden Autumn Woods
        ("tree_oak_fall.glb", "biomes/autumn/nature-kit/tree_oak_fall.glb"),
        ("tree_cone_fall.glb", "biomes/autumn/nature-kit/tree_cone_fall.glb"),
        ("tree_detailed_fall.glb", "biomes/autumn/nature-kit/tree_detailed_fall.glb"),
        ("tree_tall_fall.glb", "biomes/autumn/nature-kit/tree_tall_fall.glb"),
        ("crops_wheatStageB.glb", "biomes/autumn/nature-kit/crops_wheatStageB.glb"),
        ("crop_pumpkin.glb", "biomes/autumn/nature-kit/crop_pumpkin.glb"),
        ("log_stackLarge.glb", "biomes/autumn/nature-kit/log_stackLarge.glb"),
        ("fence_planks.glb", "biomes/autumn/nature-kit/fence_planks.glb"),
        # Red Rock Desert Canyon
        ("cactus_tall.glb", "biomes/desert/nature-kit/cactus_tall.glb"),
        ("cactus_short.glb", "biomes/desert/nature-kit/cactus_short.glb"),
        ("cliff_block_rock.glb", "biomes/desert/nature-kit/cliff_block_rock.glb"),
        ("rock_tallE.glb", "biomes/desert/nature-kit/rock_tallE.glb"),
        ("rock_largeD.glb", "biomes/desert/nature-kit/rock_largeD.glb"),
        ("statue_obelisk.glb", "biomes/desert/nature-kit/statue_obelisk.glb"),
        ("campfire_bricks.glb", "biomes/desert/nature-kit/campfire_bricks.glb"),
        # Enchanted Mushroom Glade
        ("mushroom_redGroup.glb", "biomes/mushroom/nature-kit/mushroom_redGroup.glb"),
        ("mushroom_tanGroup.glb", "biomes/mushroom/nature-kit/mushroom_tanGroup.glb"),
        ("tree_fat.glb", "biomes/mushroom/nature-kit/tree_fat.glb"),
        ("statue_ring.glb", "biomes/mushroom/nature-kit/statue_ring.glb"),
        ("flower_purpleA.glb", "biomes/mushroom/nature-kit/flower_purpleA.glb"),
        ("stone_tallC.glb", "biomes/mushroom/nature-kit/stone_tallC.glb"),
        # Pirate Cove / Docks
        ("tree_palm.glb", "biomes/pirate/nature-kit/tree_palm.glb"),
        ("tree_palmTall.glb", "biomes/pirate/nature-kit/tree_palmTall.glb"),
        ("tree_palmBend.glb", "biomes/pirate/nature-kit/tree_palmBend.glb"),
        ("canoe.glb", "biomes/pirate/nature-kit/canoe.glb"),
    ],
    "city-kit-suburban": [
        ("building-type-a.glb", "biomes/suburban/city-kit-suburban/building-type-a.glb"),
        ("building-type-b.glb", "biomes/suburban/city-kit-suburban/building-type-b.glb"),
        ("building-type-c.glb", "biomes/suburban/city-kit-suburban/building-type-c.glb"),
        ("building-type-d.glb", "biomes/suburban/city-kit-suburban/building-type-d.glb"),
        ("building-type-f.glb", "biomes/suburban/city-kit-suburban/building-type-f.glb"),
        ("building-type-h.glb", "biomes/suburban/city-kit-suburban/building-type-h.glb"),
        ("building-type-k.glb", "biomes/suburban/city-kit-suburban/building-type-k.glb"),
        ("building-type-m.glb", "biomes/suburban/city-kit-suburban/building-type-m.glb"),
        ("building-type-r.glb", "biomes/suburban/city-kit-suburban/building-type-r.glb"),
        ("tree-large.glb", "biomes/suburban/city-kit-suburban/tree-large.glb"),
        ("tree-small.glb", "biomes/suburban/city-kit-suburban/tree-small.glb"),
        ("fence.glb", "biomes/suburban/city-kit-suburban/fence.glb"),
        ("planter.glb", "biomes/suburban/city-kit-suburban/planter.glb"),
    ],
    "tower-defense-kit": [
        ("tower-round-bottom-a.glb", "biomes/medieval/tower-defense-kit/tower-round-bottom-a.glb"),
        ("tower-round-roof-a.glb", "biomes/medieval/tower-defense-kit/tower-round-roof-a.glb"),
        ("tower-square-bottom-a.glb", "biomes/medieval/tower-defense-kit/tower-square-bottom-a.glb"),
        ("tower-square-roof-a.glb", "biomes/medieval/tower-defense-kit/tower-square-roof-a.glb"),
        ("detail-tree-large.glb", "biomes/medieval/tower-defense-kit/detail-tree-large.glb"),
        ("detail-rocks-large.glb", "biomes/medieval/tower-defense-kit/detail-rocks-large.glb"),
        ("wood-structure.glb", "biomes/medieval/tower-defense-kit/wood-structure.glb"),
        ("detail-crystal-large.glb", "biomes/medieval/tower-defense-kit/detail-crystal-large.glb"),
        ("snow-detail-crystal-large.glb", "biomes/snow/tower-defense-kit/snow-detail-crystal-large.glb"),
        ("enemy-ufo-a.glb", "biomes/surreal/tower-defense-kit/enemy-ufo-a.glb"),
        ("enemy-ufo-b.glb", "biomes/surreal/tower-defense-kit/enemy-ufo-b.glb"),
    ],
    "hexagon-kit": [
        ("building-dock.glb", "biomes/pirate/hexagon-kit/building-dock.glb"),
        ("building-port.glb", "biomes/pirate/hexagon-kit/building-port.glb"),
        ("unit-ship.glb", "biomes/pirate/hexagon-kit/unit-ship.glb"),
        ("unit-ship-large.glb", "biomes/pirate/hexagon-kit/unit-ship-large.glb"),
        ("water-rocks.glb", "biomes/pirate/hexagon-kit/water-rocks.glb"),
        ("building-castle.glb", "biomes/medieval/hexagon-kit/building-castle.glb"),
        ("building-mill.glb", "biomes/medieval/hexagon-kit/building-mill.glb"),
        ("building-village.glb", "biomes/medieval/hexagon-kit/building-village.glb"),
        ("sand-rocks.glb", "biomes/desert/hexagon-kit/sand-rocks.glb"),
        ("building-wizard-tower.glb", "biomes/surreal/hexagon-kit/building-wizard-tower.glb"),
        ("stone-mountain.glb", "biomes/surreal/hexagon-kit/stone-mountain.glb"),
        ("unit-tower.glb", "biomes/surreal/hexagon-kit/unit-tower.glb"),
    ],
    "platformer-kit": [
        ("barrel.glb", "biomes/pirate/platformer-kit/barrel.glb"),
        ("chest.glb", "biomes/pirate/platformer-kit/chest.glb"),
        ("mushrooms.glb", "biomes/mushroom/platformer-kit/mushrooms.glb"),
        ("heart.glb", "biomes/mushroom/platformer-kit/heart.glb"),
        ("hedge.glb", "biomes/mushroom/platformer-kit/hedge.glb"),
        ("block-moving-blue.glb", "biomes/surreal/platformer-kit/block-moving-blue.glb"),
        ("block-grass-hexagon.glb", "biomes/surreal/platformer-kit/block-grass-hexagon.glb"),
        ("star.glb", "biomes/surreal/platformer-kit/star.glb"),
        ("jewel.glb", "biomes/surreal/platformer-kit/jewel.glb"),
        ("coin-gold.glb", "biomes/surreal/platformer-kit/coin-gold.glb"),
    ],
}


def find_zip(kit_name: str) -> Path | None:
    if not ZIP_DIR.exists():
        return None
    candidates = sorted(
        p for p in ZIP_DIR.glob("*.zip")
        if kit_name in p.name and "(1)" not in p.name
    )
    return candidates[0] if candidates else None


def extract() -> None:
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    extracted = 0
    textures = 0
    missing = 0
    total_bytes = 0

    for kit, items in ASSET_PLAN.items():
        zip_path = find_zip(kit)
        raw_kit_dir = RAW_DIR / kit
        dest_dirs: set[Path] = set()

        if zip_path is not None:
            with zipfile.ZipFile(zip_path, "r") as zf:
                by_basename = {
                    os.path.basename(m): m
                    for m in zf.namelist()
                    if m.lower().endswith(".glb")
                }
                colormap_member = next(
                    (
                        m
                        for m in zf.namelist()
                        if m.endswith("GLB format/Textures/colormap.png")
                        or m.endswith("GLTF format/Textures/colormap.png")
                    ),
                    None,
                )
                for src_name, dest_rel in items:
                    member = by_basename.get(src_name)
                    dest = OUT_DIR / dest_rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest_dirs.add(dest.parent)
                    if member:
                        data = zf.read(member)
                        dest.write_bytes(data)
                        extracted += 1
                        total_bytes += len(data)
                    else:
                        print(f"[warn] {src_name} not found in {zip_path.name}")
                        missing += 1

                if colormap_member:
                    cmap_data = zf.read(colormap_member)
                    for d in dest_dirs:
                        tex_path = d / "Textures" / "colormap.png"
                        tex_path.parent.mkdir(parents=True, exist_ok=True)
                        tex_path.write_bytes(cmap_data)
                        textures += 1
                        total_bytes += len(cmap_data)

        elif raw_kit_dir.exists():
            raw_files = {p.name: p for p in raw_kit_dir.rglob("*.glb")}
            colormap_file = next(raw_kit_dir.rglob("Textures/colormap.png"), None)
            for src_name, dest_rel in items:
                src = raw_files.get(src_name)
                dest = OUT_DIR / dest_rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest_dirs.add(dest.parent)
                if src:
                    shutil.copy2(src, dest)
                    extracted += 1
                    total_bytes += dest.stat().st_size
                else:
                    print(f"[warn] {src_name} not found in {raw_kit_dir}")
                    missing += 1
            if colormap_file:
                for d in dest_dirs:
                    tex_path = d / "Textures" / "colormap.png"
                    tex_path.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(colormap_file, tex_path)
                    textures += 1
                    total_bytes += tex_path.stat().st_size
        else:
            print(f"[info] Kit '{kit}' archive not found — client will use fallback primitives.")
            missing += len(items)

    mb = total_bytes / (1024 * 1024)
    print(f"Done: extracted {extracted} GLB files + {textures} colormap textures ({mb:.2f} MB), {missing} missing.")


if __name__ == "__main__":
    extract()
