use epikblox_native::{input::InputFrame,map::Map,physics::Physics};
use glam::{Mat4,Vec3};
use std::sync::Arc;
#[test]
fn a_dead_players_limbs_fall_collide_with_the_floor_and_disappear_on_leave(){
    let map=Map::read(br#"{"spawns":[[0,0.1,0]],"parts":[{"p":[0,-1,0],"s":[100,2,100]}]}"#).unwrap();
    let mut world=Physics::new(Arc::new(map)).unwrap();
    let bones=std::array::from_fn(|i|Mat4::from_translation(Vec3::new(i as f32-3.,8.,4.)));
    let bounds=[[-0.5,-0.5,-0.5,0.5,0.5,0.5];6];
    world.break_character("test",bones,bounds,Vec3::ZERO);
    for _ in 0..120 {world.step(InputFrame::default());}
    let pose=world.debris_pose("test").unwrap();
    for bone in pose {let y=bone.w_axis.y; assert!(y>0.1&&y<1.5,"limb height {y}");}
    assert!(pose[2].w_axis.distance(pose[3].w_axis)>1.);
    world.retain_debris(&[]);
    assert!(world.debris_pose("test").is_none());
}
