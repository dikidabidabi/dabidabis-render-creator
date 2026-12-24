# Geometry rules
- Resolve structural wall/opening caps and column spans from upper slab/column supports in shared level geometry for every 3D/section consumer; exclude wall bases from finish footprints and keep section finish unions separate to prevent overlaps.
- Wall/opening caps default to 50 mm below the next FFL wherever no upper slab covers them, so uncovered walls never stop at a neighbouring slab's underside.
- Structural columns start at the current slab's top surface and stop at the upper slab/column support surface; where neither exists, they reach the next FFL.
- Full-model floor visibility filters physical copies after calculating elevations, preserving upper supports and the original framing.

- Lighting simulation uses shared Detail 3D room/window geometry and pure bounded-grid lux estimation; keep calculation tests outside routes and explicitly label diffuse-sky/Lambertian assumptions.

- Roof prisms derive from the Sketch roof mesh triangles and retain slope planes and roof IDs; shared level geometry feeds 3D and sections, while physical stacks place roof entities only on their owning level to match Sketch placement.
