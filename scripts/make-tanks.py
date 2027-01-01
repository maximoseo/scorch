"""Build five low-poly Scorch tank classes as GLBs with separate animated parts.

Run: blender --background --python scripts/make-tanks.py
Outputs public/tanks/<class>.glb and multi-angle check renders in /tmp/tank-check.
All geometry is original procedural work (no external assets).
"""
import bpy
import math
import os
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "tanks")
CHECK = "/tmp/tank-check"
os.makedirs(OUT, exist_ok=True)
os.makedirs(CHECK, exist_ok=True)

# ---------------------------------------------------------------- materials
def mat(name, color, metallic=0.0, rough=0.6):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough
    return m

PAINT = mat("Paint", (0.8, 0.8, 0.8), 0.15, 0.45)
TRACK = mat("Track", (0.08, 0.08, 0.09), 0.3, 0.8)
WHEEL = mat("Wheel", (0.16, 0.16, 0.18), 0.6, 0.4)
BARREL = mat("Barrel", (0.55, 0.53, 0.5), 0.8, 0.35)
DETAIL = mat("Detail", (0.1, 0.1, 0.11), 0.4, 0.6)

def clear():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for block in list(bpy.data.meshes):
        if block.users == 0:
            bpy.data.meshes.remove(block)

def rebase(obj, pivot):
    """Move mesh data so the object origin sits at pivot (world)."""
    obj.data.transform(Matrix.Translation(-Vector(pivot)))
    obj.location = pivot

def box(name, size, loc, material, bevel=0.06, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = (size[0] / 2, size[1] / 2, size[2] / 2)
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        m = o.modifiers.new("bev", 'BEVEL')
        m.width = bevel
        m.segments = 2
        bpy.ops.object.modifier_apply(modifier=m.name)
    o.data.materials.append(material)
    if parent:
        o.parent = parent
        o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def cyl(name, r, depth, loc, material, axis='Z', verts=14, parent=None):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=loc)
    o = bpy.context.active_object
    o.name = name
    if axis == 'X':
        o.rotation_euler = (0, math.pi / 2, 0)
    elif axis == 'Y':
        o.rotation_euler = (math.pi / 2, 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    o.data.materials.append(material)
    if parent:
        o.parent = parent
        o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

# ---------------------------------------------------------------- builder
def build(cls, p):
    clear()
    s = p["scale"]
    hl, hw, hh = p["hullLen"], p["hullW"], p["hullH"]
    track_h = p["trackH"]
    wr = p["wheelR"]
    tz = hw / 2 + 0.18  # track centre offset (Blender Y)

    body = box("Body", (hl, hw, hh), (0, 0, track_h + hh / 2), PAINT, bevel=0.1)
    # sloped glacis plate
    box("Glacis", (hl * 0.3, hw * 0.96, hh * 0.7), (hl * 0.42, 0, track_h + hh * 0.55), PAINT, bevel=0.05, parent=body)
    # tracks
    for side, sy in (("L", tz), ("R", -tz)):
        t = box(f"Track_{side}", (hl + 0.5, 0.62, track_h), (0, sy, track_h / 2), TRACK, bevel=0.16, parent=body)
        # road wheels
        n = 5
        for i in range(n):
            x = -hl / 2 + 0.5 + i * (hl - 1.0) / (n - 1)
            cyl(f"Wheel_{side}{i}", wr, 0.5, (x, sy, wr), WHEEL, axis='Y', verts=12, parent=body)
    # turret
    ty = track_h + hh + p["turretR"] * 0.55
    turret = cyl("Turret", p["turretR"], p["turretR"] * 1.1, (0, 0, ty), PAINT, axis='Z', verts=16)
    turret.parent = body
    turret.matrix_parent_inverse = body.matrix_world.inverted()
    rebase(turret, (0, 0, ty))
    # barrel (origin at turret centre, points +X)
    bl = p["barrelLen"]
    barrel = cyl("Barrel", p["barrelR"], bl, (bl / 2 + p["turretR"] * 0.6, 0, ty), BARREL, axis='X', verts=12)
    barrel.parent = turret
    barrel.matrix_parent_inverse = turret.matrix_world.inverted()
    rebase(barrel, (0, 0, ty))
    # muzzle brake
    mb = cyl("Muzzle", p["barrelR"] * 1.5, 0.4, (bl + p["turretR"] * 0.6, 0, ty), DETAIL, axis='X', verts=12)
    mb.parent = barrel
    mb.matrix_parent_inverse = barrel.matrix_world.inverted()
    rebase(mb, (0, 0, ty))
    # hatch + detail
    cyl("Hatch", p["turretR"] * 0.4, 0.25, (-p["turretR"] * 0.3, 0, ty + p["turretR"] * 0.6), DETAIL, axis='Z', verts=12, parent=turret)

    if cls == "heavy":
        for sy in (tz + 0.34, -tz - 0.34):
            box(f"Plate_{sy:.1f}", (hl * 0.8, 0.18, hh * 0.8), (0, sy, track_h + hh / 2), DETAIL, bevel=0.03, parent=body)
    if cls == "artillery":
        box("Counterweight", (0.7, hw * 0.7, hh * 0.6), (-hl * 0.45, 0, track_h + hh * 0.6), DETAIL, bevel=0.05, parent=body)
    if cls == "engineer":
        arm = box("Crane", (2.2, 0.22, 0.22), (-hl * 0.2, hw * 0.3, track_h + hh + 0.7), DETAIL, bevel=0.03, parent=body)
        arm.rotation_euler = (0, -0.5, 0)
        box("Cargo", (1.2, hw * 0.7, 0.7), (-hl * 0.3, 0, track_h + hh + 0.35), PAINT, bevel=0.06, parent=body)
    if cls == "scout":
        box("Antenna", (0.05, 0.05, 1.4), (-hl * 0.35, hw * 0.3, track_h + hh + 0.7), DETAIL, bevel=0.0, parent=body)

    # marker mount point above the tank
    bpy.ops.object.empty_add(location=(0, 0, ty + p["turretR"] + 1.2))
    mk = bpy.context.active_object
    mk.name = "Marker"
    mk.parent = body
    mk.matrix_parent_inverse = body.matrix_world.inverted()

    # scale whole assembly to world-friendly size (x10)
    for o in bpy.data.objects:
        if o.parent is None:
            o.scale = (10 * s, 10 * s, 10 * s)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.transform_apply(scale=True)

    total = sum(tris(o) for o in bpy.data.objects if o.type == 'MESH')
    print(f"[tank] {cls}: {total} triangles")
    assert total < 15000, f"{cls} over budget: {total}"

    bpy.ops.object.select_all(action='SELECT')
    path = os.path.join(OUT, f"{cls}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True)
    print(f"[tank] wrote {path} ({os.path.getsize(path)} bytes)")
    return total

def render_checks(cls):
    # four angles, Cycles CPU, tiny + fast
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.cycles.device = 'CPU'
    scene.render.resolution_x = 300
    scene.render.resolution_y = 220
    scene.render.film_transparent = False
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.05, 0.05, 0.08, 1)
    bg.inputs[1].default_value = 1.0
    # key light
    bpy.ops.object.light_add(type='SUN', location=(40, -40, 60))
    sun = bpy.context.active_object
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(35))
    views = {
        "side": ((0, -90, 22), (math.radians(90), 0, 0)),
        "front": ((90, 0, 22), (math.radians(90), 0, math.radians(90))),
        "top": ((0, 0, 95), (0, 0, 0)),
        "iso": ((60, -60, 45), (math.radians(60), 0, math.radians(45))),
    }
    for name, (loc, rot) in views.items():
        bpy.ops.object.camera_add(location=loc, rotation=rot)
        cam = bpy.context.active_object
        cam.data.lens = 50
        scene.camera = cam
        scene.render.filepath = os.path.join(CHECK, f"{cls}_{name}.png")
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam)
    bpy.data.objects.remove(sun)

CLASSES = {
    "standard": dict(scale=1.0, hullLen=4.6, hullW=2.2, hullH=1.0, turretR=1.0, barrelLen=3.0, barrelR=0.16, wheelR=0.55, trackH=1.0),
    "scout": dict(scale=0.9, hullLen=4.0, hullW=1.9, hullH=0.8, turretR=0.8, barrelLen=2.6, barrelR=0.12, wheelR=0.48, trackH=0.9),
    "heavy": dict(scale=1.15, hullLen=5.2, hullW=2.6, hullH=1.2, turretR=1.2, barrelLen=3.2, barrelR=0.22, wheelR=0.62, trackH=1.2),
    "artillery": dict(scale=1.0, hullLen=4.6, hullW=2.2, hullH=1.0, turretR=1.15, barrelLen=4.3, barrelR=0.18, wheelR=0.55, trackH=1.0),
    "engineer": dict(scale=1.04, hullLen=4.6, hullW=2.2, hullH=1.0, turretR=0.95, barrelLen=2.4, barrelR=0.16, wheelR=0.55, trackH=1.0),
}

if __name__ == "__main__":
    for cls, p in CLASSES.items():
        build(cls, p)
        render_checks(cls)
    print("[tank] done")