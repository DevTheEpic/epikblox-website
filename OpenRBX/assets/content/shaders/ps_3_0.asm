    ps_3_0
    def c1, -9.99999982e-015, 10000000, 2, -1
    def c2, -0.119999997, 1.58730161, -2, 3
    def c3, 0.340000004, 0.5, 0, 0
    dcl_texcoord v0.xy
    dcl_texcoord1 v1.xyz
    dcl_texcoord2 v2.xyz
    dcl_2d s0
    dsx r0.xy, v0
    dsy r0.zw, v0.xyxy
    dsx r1.xyz, v1
    nrm r2.xyz, v2
    mul r3.xyz, r1.yzxw, r2.zxyw
    mad r3.xyz, r2.yzxw, r1.zxyw, -r3
    dp3 r1.x, r1, r1
    rsq r1.x, r1.x
    rcp r1.x, r1.x
    mul r1.yzw, r0.z, r3.xxyz
    mul r3.xyz, r0.w, r3
    dsy r4.xyz, v1
    mul r5.xyz, r2.yzxw, r4.zxyw
    mad r5.xyz, r4.yzxw, r2.zxyw, -r5
    dp3 r0.z, r4, r4
    rsq r0.z, r0.z
    rcp r0.z, r0.z
    max r2.w, r1.x, r0.z
    add r0.z, r2.w, c2.x
    mul_sat r0.z, r0.z, c2.y
    mad r1.xyz, r5, r0.x, r1.yzww
    mad r0.xyw, r5.xyzz, r0.y, r3.xyzz
    dp3 r1.w, r1, r1
    add r2.w, r1.w, c1.x
    rsq r1.w, r1.w
    cmp r1.w, r2.w, r1.w, c1.y
    mul r1.xyz, r1.w, r1
    texld r3, v0, s0
    mad r3.xyz, r3, c1.z, c1.w
    mul r1.xyz, r1, r3.x
    mad r1.xyz, r2, r3.z, r1
    dp3_sat r1.w, r2, c0
    dp3 r2.x, r0.xyww, r0.xyww
    add r2.y, r2.x, c1.x
    rsq r2.x, r2.x
    cmp r2.x, r2.y, r2.x, c1.y
    mul r0.xyw, r0, r2.x
    mad r0.xyw, r0, r3.y, r1.xyzz
    nrm r1.xyz, r0.xyww
    dp3_sat r0.x, r1, c0
    add r0.x, -r1.w, r0.x
    mul r0.x, r0.x, c0.w
    mad r0.y, r0.z, c2.z, c2.w
    mul r0.z, r0.z, r0.z
    mad r0.y, r0.y, -r0.z, -c1.w
    mul r0.x, r0.y, r0.x
    mad oC0.xyz, r0.x, c3.x, c3.y
    mov oC0.w, -c1.w
