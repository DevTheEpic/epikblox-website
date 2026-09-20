export function createWorldColors(saturation=1.3,brightness=1.25) {
  const configured=new WeakSet();
  const amount={value:saturation};
  const exposure={value:Math.max(.001,brightness)};
  return scene=>scene.traverse(object=>{
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(const material of materials) {
      if(!material||configured.has(material)||material.isShaderMaterial)continue;
      configured.add(material);
      const original=material.onBeforeCompile;
      const key=material.customProgramCacheKey();
      material.onBeforeCompile=function(shader,renderer) {
        original.call(this,shader,renderer);
        shader.uniforms.epikWorldSaturation=amount;
        shader.uniforms.epikCanvasBrightness=exposure;
        const end=shader.fragmentShader.lastIndexOf('}');
        shader.fragmentShader='uniform float epikWorldSaturation;\nuniform float epikCanvasBrightness;\n'+
          shader.fragmentShader.slice(0,end)+`
          vec3 displayColor=clamp(gl_FragColor.rgb,0.0,1.0);
          displayColor=clamp(displayColor*epikCanvasBrightness,0.0,1.0);
          float luminance=dot(displayColor,vec3(.213,.715,.072));
          gl_FragColor.rgb=mix(vec3(luminance),displayColor,epikWorldSaturation)/epikCanvasBrightness;
        `+shader.fragmentShader.slice(end);
      };
      material.customProgramCacheKey=()=>key+'|epik-world-colors-1';
      material.needsUpdate=true;
    }
  });
}
