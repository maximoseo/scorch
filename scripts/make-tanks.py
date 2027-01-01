"""Build five distinct, real-looking low-poly Scorch tank classes as GLBs.

Run: blender --background --python scripts/make-tanks.py
Outputs public/tanks/<class>.glb plus optional multi-angle renders in TANK_CHECK_DIR.
All geometry is original procedural work. Parts are named for runtime animation:
Body, Turret, Barrel, Muzzle, Track_L/R, Wheel_L/R#, Marker.

Every part is placed in world space via place(), then parented with an explicit
local offset so origins (animation pivots) land exactly where intended.
"""
import bpy
import math
import os
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "tanks")
CHECK = os.environ.get("TANK_CHECK_DIR")
os.makedirs(OUT, exist_ok=True)
if CHECK:
    os.makedirs(CHECK, exist_ok=True)
IDENT = Matrix.Identity(4)


def mat(name, color, metallic=0.0, rough=0.6):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    return m


PAINT = mat("Paint", (0.8, 0.8, 0.8), 0.2, 0.42)
PAINT_LIGHT = mat("PaintLight", (0.95, 0.95, 0.95), 0.2, 0.38)
PAINT_DARK = mat("PaintDark", (0.3, 0.3, 0.3), 0.2, 0.55)
STRIPE = mat("Stripe", (0.9, 0.9, 0.9), 0.1, 0.4)
TRACK = mat("Track", (0.10, 0.10, 0.11), 0.4, 0.75)
LINK = mat("Link", (0.22, 0.22, 0.24), 0.6, 0.5)
WHEEL = mat("Wheel", (0.20, 0.20, 0.22), 0.5, 0.45)
RUBBER = mat("Rubber", (0.06, 0.06, 0.07), 0.1, 0.9)
BARREL = mat("Barrel", (0.52, 0.50, 0.47), 0.85, 0.32)
DETAIL = mat("Detail", (0.12, 0.12, 0.13), 0.4, 0.6)
DECAL = mat("Decal", (0.95, 0.95, 0.95), 0.0, 0.5)


def clear():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for block in list(bpy.data.meshes):
        if block.users == 0:
            bpy.data.meshes.remove(block)


def place(o, world_center, pivot, parent=None, parent_pivot=(0, 0, 0)):
    """Origin at pivot; geometry stays at world_center; clean local parenting."""
    if o.data is not None:
        o.data.transform(Matrix.Translation(Vector(world_center) - Vector(pivot)))
    if parent is not None:
        o.parent = parent
        o.matrix_parent_inverse = IDENT
        o.location = Vector(pivot) - Vector(parent_pivot)
    else:
        o.location = Vector(pivot)
    bpy.context.view_layer.update()


def box(name, size, material, bevel=0.05, rot=None):
    # unit cube has edge 1, so scale by the full target size (not size/2)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = name
    o.scale = (size[0], size[1], size[2])
    if rot:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    if bevel:
        m = o.modifiers.new("bev", 'BEVEL')
        m.width = bevel
        m.segments = 1
        bpy.ops.object.modifier_apply(modifier=m.name)
    o.data.materials.append(material)
    return o


def cyl(name, r, depth, material, axis='Z', verts=14):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = name
    if axis == 'X':
        o.rotation_euler = (0, math.pi / 2, 0)
    elif axis == 'Y':
        o.rotation_euler = (math.pi / 2, 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    o.data.materials.append(material)
    return o


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def track_side(side, sy, p, body, bp):
    L, H, W, wr = p["trackLen"], p["trackH"], p["trackW"], p["wheelR"]
    zc = H / 2
    place(box(f"Track_{side}", (L, W, H), TRACK, bevel=H * 0.42), (0, sy, zc), (0, sy, zc), body, bp)
    n = p["links"]
    for i in range(n):
        x = -L / 2 + H * 0.4 + (i + 0.5) * (L - H * 0.8) / n
        for zz in (H - 0.06, 0.06):
            place(box(f"Link_{side}_{i}_{zz:.0f}", (0.28, W + 0.06, 0.16), LINK, bevel=0.0),
                  (x, sy, zz), (x, sy, zz), body, bp)
    nw = p["wheels"]
    for i in range(nw):
        x = -L / 2 + H * 0.55 + (i + 0.5) * (L - H * 1.1) / nw
        wc = (x, sy, wr + 0.08)
        place(cyl(f"Wheel_{side}{i}", wr, W * 0.7, WHEEL, axis='Y', verts=10), wc, wc, body, bp)
    sx = -L / 2 + H * 0.35
    sc = (sx, sy, zc)
    place(cyl(f"Sprocket_{side}", wr * 0.95, W * 0.8, WHEEL, axis='Y', verts=12), sc, sc, body, bp)
    for k in range(8):
        a = k * math.pi / 4
        tc = (sx + math.cos(a) * wr * 0.95, sy, zc + math.sin(a) * wr * 0.95)
        place(box(f"Tooth_{side}{k}", (0.18, W * 0.8, 0.18), LINK, bevel=0.0), tc, tc, body, bp)
    ix = L / 2 - H * 0.35
    ic = (ix, sy, zc)
    place(cyl(f"Idler_{side}", wr * 0.8, W * 0.75, WHEEL, axis='Y', verts=14), ic, ic, body, bp)
    place(box(f"Guard_{side}", (L * 0.98, W + 0.18, 0.16), PAINT_DARK, bevel=0.03),
          (0, sy, H + 0.06), (0, sy, H + 0.06), body, bp)


def build(cls, p):
    clear()
    hl, hw, hh = p["hullLen"], p["hullW"], p["hullH"]
    tz = hw / 2 + p["trackW"] / 2 + 0.05
    th = p["trackH"]
    hull_z = th + hh / 2 - 0.1
    bp = (0, 0, hull_z)

    body = box("Body", (hl, hw, hh), PAINT, bevel=0.12)
    place(body, bp, bp)
    place(box("Glacis", (hl * 0.34, hw * 0.94, hh * 0.9), PAINT, bevel=0.06, rot=(0, math.radians(-22), 0)),
          (hl * 0.42, 0, hull_z - hh * 0.12), (hl * 0.42, 0, hull_z - hh * 0.12), body, bp)
    place(box("Rear", (hl * 0.16, hw * 0.9, hh * 0.7), PAINT_DARK, bevel=0.05),
          (-hl * 0.46, 0, hull_z), (-hl * 0.46, 0, hull_z), body, bp)
    for sy in (hw / 2 + 0.02, -hw / 2 - 0.02):
        place(box(f"Skirt_{sy:.1f}", (hl * 0.7, 0.1, hh * 0.5), PAINT_DARK, bevel=0.02),
              (0, sy, hull_z - hh * 0.3), (0, sy, hull_z - hh * 0.3), body, bp)
        # team stripe along the hull side
        place(box(f"Stripe_{sy:.1f}", (hl * 0.55, 0.06, 0.28), STRIPE, bevel=0.0),
              (0, sy + (0.06 if sy > 0 else -0.06), hull_z + hh * 0.1), (0, sy, hull_z + hh * 0.1), body, bp)

    track_side("L", tz, p, body, bp)
    track_side("R", -tz, p, body, bp)

    # turret (origin at its centre for yaw)
    tx = -hl * 0.05
    ty = th + hh + p["turretH"] * 0.4
    tp = (tx, 0, ty)
    tw = p["turretW"]
    turret = box("Turret", (p["turretLen"], tw, p["turretH"]), PAINT_LIGHT, bevel=0.14)
    place(turret, tp, tp, body, bp)
    place(box("Mantlet", (0.5, tw * 0.6, p["turretH"] * 0.7), PAINT_DARK, bevel=0.08),
          (tx + p["turretLen"] / 2 + 0.1, 0, ty), tp, turret, tp)
    place(cyl("Hatch", tw * 0.26, 0.22, DETAIL, axis='Z', verts=12),
          (tx - p["turretLen"] * 0.2, tw * 0.18, ty + p["turretH"] / 2 + 0.08), tp, turret, tp)
    place(cyl("Antenna", 0.035, p["antenna"], DETAIL, axis='Z', verts=6),
          (tx - p["turretLen"] * 0.35, -tw * 0.3, ty + p["turretH"] / 2 + p["antenna"] / 2), tp, turret, tp)
    place(box("Decal", (0.5, 0.04, 0.5), DECAL, bevel=0.0), (tx, tw / 2 + 0.02, ty), tp, turret, tp)

    # Pitch the gun and all its children about the breech inside the mantlet.
    bl = p["barrelLen"]
    bx = p["turretLen"] / 2 - 0.3  # breech starts inside the mantlet
    breech = (tx + bx, 0, ty)
    barrel = cyl("Barrel", p["barrelR"], bl, BARREL, axis='X', verts=12)
    place(barrel, (tx + bx + bl / 2, 0, ty), breech, turret, tp)
    mb = cyl("Muzzle", p["barrelR"] * 1.6, 0.5, DETAIL, axis='X', verts=12)
    place(mb, (tx + bx + bl, 0, ty), breech, barrel, breech)
    for k in range(2):
        place(box(f"Slot{k}", (0.12, p["barrelR"] * 3.4, p["barrelR"] * 1.2), RUBBER, bevel=0.0),
              (tx + bx + bl - 0.1 + k * 0.2, 0, ty), breech, barrel, breech)

    if cls == "heavy":
        for sy in (tz + p["trackW"] / 2 + 0.06, -tz - p["trackW"] / 2 - 0.06):
            place(box(f"Armor_{sy:.1f}", (hl * 0.8, 0.16, hh * 0.8), PAINT_DARK, bevel=0.04),
                  (0, sy, hull_z), (0, sy, hull_z), body, bp)
        for sy in (hw * 0.3, -hw * 0.3):
            place(box(f"Exhaust_{sy:.1f}", (0.3, 0.3, 0.6), DETAIL, bevel=0.03),
                  (-hl * 0.45, sy, hull_z + hh / 2 + 0.2), (-hl * 0.45, sy, hull_z + hh / 2 + 0.2), body, bp)
    if cls == "artillery":
        place(box("Spade", (0.5, hw * 0.8, 0.7), DETAIL, bevel=0.04, rot=(0, math.radians(20), 0)),
              (-hl * 0.5, 0, hull_z - hh * 0.3), (-hl * 0.5, 0, hull_z - hh * 0.3), body, bp)
        place(box("Recoil", (1.2, p["barrelR"] * 4, p["barrelR"] * 4), PAINT_DARK, bevel=0.04),
              (tx + bx + 0.6, 0, ty), breech, barrel, breech)
    if cls == "engineer":
        place(box("Crane", (2.4, 0.24, 0.24), DETAIL, bevel=0.03, rot=(0, math.radians(-28), 0)),
              (-hl * 0.15, hw * 0.32, hull_z + hh / 2 + 0.6), (-hl * 0.15, hw * 0.32, hull_z + hh / 2 + 0.6), body, bp)
        place(box("Cargo", (1.3, hw * 0.7, 0.8), PAINT_DARK, bevel=0.06),
              (-hl * 0.28, 0, hull_z + hh / 2 + 0.4), (-hl * 0.28, 0, hull_z + hh / 2 + 0.4), body, bp)
        place(box("Blade", (0.2, hw * 1.1, hh * 0.7), DETAIL, bevel=0.04, rot=(0, math.radians(12), 0)),
              (hl * 0.52, 0, hull_z - hh * 0.35), (hl * 0.52, 0, hull_z - hh * 0.35), body, bp)
    if cls == "scout":
        place(cyl("Antenna2", 0.03, 1.8, DETAIL, axis='Z', verts=6),
              (-hl * 0.3, hw * 0.3, hull_z + hh / 2 + 0.9), (-hl * 0.3, hw * 0.3, hull_z + hh / 2 + 0.9), body, bp)
        place(box("Rack", (0.8, hw * 0.6, 0.3), DETAIL, bevel=0.03),
              (-hl * 0.35, 0, hull_z + hh / 2 + 0.15), (-hl * 0.35, 0, hull_z + hh / 2 + 0.15), body, bp)

    bpy.ops.object.empty_add(location=(0, 0, 0))
    mk = bpy.context.active_object
    mk.name = "Marker"
    place(mk, (0, 0, ty + p["turretH"] + 1.4), (0, 0, ty + p["turretH"] + 1.4), body, bp)

    # Bake the world scale uniformly into every part's geometry AND location so
    # the hierarchy stays consistent (node scales remain 1; pivots stay correct).
    # Track length is the reference. Only TankView applies the class size.
    U = 50 / p["trackLen"]
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            o.data.transform(Matrix.Scale(U, 4))
        o.location = Vector(o.location) * U
    bpy.context.view_layer.update()

    # structural test: key parts must touch their parent (no floating pieces)
    def world_aabb(o):
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        mn = Vector((min(p[i] for p in pts) for i in range(3)))
        mx = Vector((max(p[i] for p in pts) for i in range(3)))
        return mn, mx

    def touches(a, b, margin=1.5):
        amin, amax = world_aabb(a)
        bmin, bmax = world_aabb(b)
        return all(amin[i] <= bmax[i] + margin and bmin[i] <= amax[i] + margin for i in range(3))

    assert touches(turret, body), f"{cls}: turret floats above hull"
    for degrees in (0, 45, 90):
        barrel.rotation_euler.y = -math.radians(degrees)
        bpy.context.view_layer.update()
        assert touches(barrel, turret, 0), f"{cls}: detached gun at {degrees}"
    barrel.rotation_euler.y = 0
    bpy.context.view_layer.update()
    assert touches(bpy.data.objects["Track_L"], body), f"{cls}: track detached from hull"

    total = sum(tris(o) for o in bpy.data.objects if o.type == 'MESH')
    print(f"[tank] {cls}: {total} triangles")
    assert total < 15000, f"{cls} over budget: {total}"
    bpy.ops.object.select_all(action='SELECT')
    path = os.path.join(OUT, f"{cls}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
    print(f"[tank] wrote {path} ({os.path.getsize(path)} bytes)")


def render_checks(cls):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 20
    scene.cycles.device = 'CPU'
    scene.render.resolution_x = 560
    scene.render.resolution_y = 400
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.06, 0.06, 0.09, 1)
    bg.inputs[1].default_value = 1.0
    bpy.ops.object.light_add(type='SUN', location=(50, -50, 70))
    sun = bpy.context.active_object
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(52), 0, math.radians(38))
    bpy.ops.object.light_add(type='SUN', location=(-40, 50, 30))
    rim = bpy.context.active_object
    rim.data.energy = 1.6
    rim.rotation_euler = (math.radians(70), 0, math.radians(210))
    views = {
        "side": ((0, -210, 42), (math.radians(90), 0, 0)),
        "front": ((210, 0, 42), (math.radians(90), 0, math.radians(90))),
        "top": ((0, 0, 230), (0, 0, 0)),
        "iso": ((150, -150, 100), (math.radians(60), 0, math.radians(45))),
    }
    for name, (loc, rot) in views.items():
        bpy.ops.object.camera_add(location=loc, rotation=rot)
        cam = bpy.context.active_object
        cam.data.lens = 55
        scene.camera = cam
        scene.render.filepath = os.path.join(CHECK, f"{cls}_{name}.png")
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam)
    bpy.data.objects.remove(sun)
    bpy.data.objects.remove(rim)


CLASSES = {
    "standard": dict(hullLen=4.6, hullW=2.2, hullH=1.0, trackLen=5.0, trackH=1.1, trackW=0.7,
                     wheelR=0.46, wheels=5, links=9, turretLen=2.0, turretW=1.5, turretH=0.9,
                     barrelLen=3.0, barrelR=0.16, antenna=1.2),
    "scout": dict(hullLen=3.8, hullW=1.8, hullH=0.8, trackLen=4.2, trackH=0.9, trackW=0.55,
                  wheelR=0.4, wheels=4, links=8, turretLen=1.5, turretW=1.2, turretH=0.7,
                  barrelLen=2.4, barrelR=0.11, antenna=1.8),
    "heavy": dict(hullLen=5.4, hullW=2.7, hullH=1.25, trackLen=5.9, trackH=1.35, trackW=0.9,
                  wheelR=0.55, wheels=6, links=11, turretLen=2.5, turretW=1.9, turretH=1.1,
                  barrelLen=3.2, barrelR=0.24, antenna=0.9),
    "artillery": dict(hullLen=4.8, hullW=2.2, hullH=1.0, trackLen=5.2, trackH=1.1, trackW=0.7,
                      wheelR=0.46, wheels=5, links=9, turretLen=1.7, turretW=1.4, turretH=0.8,
                      barrelLen=5.0, barrelR=0.17, antenna=1.0),
    "engineer": dict(hullLen=4.8, hullW=2.3, hullH=1.05, trackLen=5.2, trackH=1.15, trackW=0.75,
                     wheelR=0.48, wheels=5, links=9, turretLen=1.8, turretW=1.5, turretH=0.85,
                     barrelLen=2.2, barrelR=0.15, antenna=1.1),
}

if __name__ == "__main__":
    for cls, p in CLASSES.items():
        build(cls, p)
        if CHECK:
            render_checks(cls)
    print("[tank] done")