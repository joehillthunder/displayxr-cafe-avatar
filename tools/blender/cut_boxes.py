"""Delete the faces of a prepared prop that fall inside boxes, e.g. a portafilter Tripo baked into
an espresso machine (Ella brings her own). Coordinates are Blender's (x, y, z-up) in the prepared
model, z as a fraction of the model's height:

  blender -b --factory-startup -P tools/blender/cut_boxes.py -- IN.glb OUT.glb "x0,x1,y0,y1,z0,z1" [...]
"""
import bpy, bmesh, sys, os
args = sys.argv[sys.argv.index('--') + 1:]
src, dst, boxes = args[0], args[1], [tuple(map(float, b.split(','))) for b in args[2:]]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(src))
ob = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
H = max(v.co.z for v in ob.data.vertices)
bm = bmesh.new(); bm.from_mesh(ob.data)
kill = [f for f in bm.faces if any(x0 <= c.x <= x1 and y0 <= c.y <= y1 and z0 * H <= c.z <= z1 * H for (x0, x1, y0, y1, z0, z1) in boxes for c in [f.calc_center_median()])]
bmesh.ops.delete(bm, geom=kill, context='FACES')
bm.to_mesh(ob.data); bm.free()
print('CUT', len(kill), 'faces')
bpy.ops.export_scene.gltf(filepath=os.path.abspath(dst), export_format='GLB', export_image_format='WEBP',
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7)
