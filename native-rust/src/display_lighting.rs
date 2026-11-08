use crate::{camera::Camera, map::Part};
use glam::{Mat4, Quat, Vec3};
use std::collections::BTreeMap;

#[repr(C)]
#[derive(Clone,Copy,Default)]
pub(super) struct Light {
    position:[f32;3],range:f32,direction:[f32;3],kind:f32,color:[f32;3],intensity:f32,
    tangent:[f32;3],angle:f32,width:f32,height:f32,shadows:f32,padding:f32
}
unsafe extern "C" {
    fn ep_light_begin(lights:*const Light,count:i32,eye:*const f32,forward:*const f32)->i32;
    fn ep_light_tile(index:i32,planes:*mut f32);
    fn ep_view_planes(planes:*mut f32);
    fn ep_light_finish();
    pub(super) fn ep_shadow_poses_begin();
    pub(super) fn ep_shadow_poses_end();
    fn ep_shadow_attachments();
    pub(super) fn ep_light_quality()->i32;
    fn ep_light_set_quality(value:i32);

    pub(super) fn ep_light_material(roughness:f32,metalness:f32);
    pub(super) fn ep_light_profile(folder:*const std::ffi::c_char);
}
pub(super) fn source(part:&Part,pose:Vec3,rotation:Quat,size:Vec3)->Option<Light>{
    let light=part.extra.get("light")?;
    let kind=match light["kind"].as_str()? {"Point"=>0.,"Spot"=>1.,"Surface"=>2.,_=>return None};
    let (axis,side,half_w,half_h,depth)=match light["face"].as_str().unwrap_or("Front"){
        "Bottom"=>(-Vec3::Y,Vec3::X,size.x,size.z,size.y),"Top"=>(Vec3::Y,Vec3::X,size.x,size.z,size.y),
        "Left"=>(-Vec3::X,Vec3::Z,size.z,size.y,size.x),"Right"=>(Vec3::X,Vec3::Z,size.z,size.y,size.x),
        "Back"=>(-Vec3::Z,Vec3::X,size.x,size.y,size.z),_=>(Vec3::Z,Vec3::X,size.x,size.y,size.z)
    };
    let normal=rotation*axis;let position=if kind==0.{pose}else{pose+normal*(depth*0.5+0.08)};
    let rgba=crate::map::parse_color(light["color"].as_str().unwrap_or("#ffffff"),1.);
    let color=[24,16,8].map(|shift|(((rgba>>shift)&255u32) as f32/255.).powf(2.2));
    let number=|s:&str,d:f64,lo:f64,hi:f64|light[s].as_f64().unwrap_or(d).clamp(lo,hi) as f32;
    Some(Light{position:position.to_array(),range:number("range",32.,1.,128.),direction:normal.to_array(),kind,color,
        intensity:number("brightness",5.,0.,50.),tangent:(rotation*side).to_array(),angle:number("angle",70.,5.,165.),
        width:half_w*0.5,height:half_h*0.5,shadows:if light["shadows"].as_bool().unwrap_or(true){1.}else{0.},padding:0.})
}
pub(super) fn factors(part:&Part)->(u8,u8){
    let f=|name:&str,default:f64| (part.extra.get(name).and_then(|v|v.as_f64()).unwrap_or(default).clamp(0.,1.)*255.).round() as u8;
    (f("roughness",0.68),f("metalness",0.))
}
pub(super) fn material(rough:u8,metal:u8){unsafe {ep_light_material(rough as f32/255.,metal as f32/255.)}}
// Primitive meshes are centered unit shapes. Their transformed local bounding
// box is conservative for spheres and cylinders as well as rotated boxes.
pub(super) struct Bounds { center:Vec3, extent:Vec3 }
impl Bounds {
    pub(super) fn primitive(mesh:i32,transform:Mat4)->Option<Self>{
        (0..4).contains(&mesh).then(||Self {
            center:transform.w_axis.truncate(),
            extent:(transform.x_axis.abs()+transform.y_axis.abs()+transform.z_axis.abs()).truncate()*0.5
        })
    }
    pub(super) fn visible(&self,planes:&[[f32;4];6])->bool{
        planes.iter().all(|&[x,y,z,w]| {
            let normal=Vec3::new(x,y,z);
            normal.dot(self.center)+w+normal.abs().dot(self.extent)>=-0.01
        })
    }
}
pub(super) fn view_planes()->[[f32;4];6]{
    let mut planes=[[0.;4];6];
    unsafe { ep_view_planes(planes.as_mut_ptr().cast()); }
    planes
}
pub(super) struct Caster{pub id:usize,pub matrix:Mat4,pub radius:f32,pub bounds:Option<Bounds>}
pub(super) fn shadows(cam:&Camera,lights:&mut [(usize,Light)],casters:&BTreeMap<i32,Vec<Caster>>,terrain:&[(i32,u32)],bones:&[(i32,Mat4)]){
    let distance=|l:&Light| (Vec3::from(l.position).distance(cam.position)-l.range).max(0.);
    lights.sort_by(|a,b|distance(&a.1).total_cmp(&distance(&b.1)).then_with(||Vec3::from(a.1.position).distance_squared(cam.position).total_cmp(&Vec3::from(b.1.position).distance_squared(cam.position))));
    let mut active=[Light::default();8];let count=lights.len().min(active.len());
    for (v,(_,light)) in active.iter_mut().zip(lights.iter()){*v=*light}
    let passes=unsafe{ep_light_begin(active.as_ptr(),count as i32,cam.position.to_array().as_ptr(),cam.forward().to_array().as_ptr())};
    if passes==0 {unsafe{ep_light_finish();}return;}
    let mut owners=vec![None];
    for (id,l) in lights.iter().take(count).filter(|(_,l)|l.shadows>0.) {
        owners.extend(std::iter::repeat_n(Some((*id,*l)),if l.kind==0.{6}else{1}));
    }
    let mut matrices=Vec::new();
    for pass in 0..passes {
        let mut planes=[[0.;4];6];
        unsafe {ep_light_tile(pass,planes.as_mut_ptr().cast());}
        let local=owners[pass as usize];
        let (center,reach)=local.map_or((cam.position,345.),|(_,l)|(Vec3::from(l.position),l.range));
        for (mesh,objects) in casters {
            matrices.clear();
            matrices.extend(objects.iter().filter(|o|local.is_none_or(|(id,_)|o.id!=id) &&
                o.matrix.w_axis.truncate().distance_squared(center)<=(reach+o.radius).powi(2) && o.bounds.as_ref().is_none_or(|b|b.visible(&planes))).map(|o|o.matrix));
            crate::display::draw_style(*mesh,&matrices,0xffffffff,0);
        }
        for &(mesh,_) in terrain{crate::display::draw_style(mesh,&[Mat4::IDENTITY],0xffffffff,2);}
        unsafe {ep_shadow_attachments();}
        for &(mesh,pose) in bones{
            if pose.w_axis.truncate().distance_squared(center)<(reach+8.).powi(2){crate::display::draw_style(mesh,&[pose],0xffffffff,0);}
        }
    }
    unsafe {ep_light_finish();}
}

pub(crate) fn cycle_quality(){unsafe{ep_light_set_quality((ep_light_quality()+1)%3);}}
pub(crate) fn quality_name()->&'static str{match unsafe{ep_light_quality()}{0=>"Low",2=>"High",_=>"Balanced"}}

#[cfg(test)]
mod visibility_tests {
    use super::*;
    fn unit_frustum() -> [[f32;4];6] {
        [[1.,0.,0.,1.],[-1.,0.,0.,1.],[0.,1.,0.,1.],[0.,-1.,0.,1.],[0.,0.,1.,1.],[0.,0.,-1.,1.]]
    }
    #[test]
    fn rotated_thin_part_is_visible_when_only_its_end_enters_the_view() {
        let transform=Mat4::from_scale_rotation_translation(
            Vec3::new(6.,0.2,0.2),Quat::from_rotation_y(0.65), Vec3::new(3.,0.,0.));
        let bounds=Bounds::primitive(1,transform).unwrap();
        assert!(bounds.visible(&unit_frustum()));
        assert!(!Bounds::primitive(1,Mat4::from_translation(Vec3::X*7.)*transform).unwrap().visible(&unit_frustum()));
    }
    #[test]
    fn culling_keeps_near_plane_intersections_and_custom_meshes() {
        let planes=unit_frustum();
        assert!(Bounds::primitive(2,Mat4::from_translation(Vec3::Z*1.4)).unwrap().visible(&planes));
        assert!(!Bounds::primitive(2,Mat4::from_translation(Vec3::Z*1.6)).unwrap().visible(&planes));
        assert!(Bounds::primitive(4,Mat4::IDENTITY).is_none());
    }
}
