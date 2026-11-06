// Keep the native interactive avatar on the same historical image in both modes.
export async function attachAvatarRoom(view){
 const background=view.scene?.background,alpha=view.renderer.getClearAlpha?.();
 if(view.scene)view.scene.background=null;view.renderer.setClearAlpha?.(0);
 return {mode:'golden-rays',dispose(){if(view.scene)view.scene.background=background;if(alpha!==undefined)view.renderer.setClearAlpha?.(alpha);}};
}
