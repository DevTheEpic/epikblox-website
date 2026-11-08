// Offline graphics comparison using the same scene and material paths as a game.
// Run from either launcher with --lighting-test. No remote game is joined.
use super::*;
use std::time::Duration;

unsafe extern "C" { fn ep_light_override(value:i32);fn ep_reset_sky_adaptation();fn ep_light_voxel_info(layout:*mut f32); }
pub(super) fn run(app:&App,assets:&Path,studio:bool,run:uuid::Uuid)->Result<()>{
    let base=app.session_file.parent().context("Missing diagnostics directory")?.join("Diagnostics");
    let out=base.join(format!("Lighting-{}-{}",if studio{"Studio"}else{"Player"},run));
    std::fs::create_dir_all(&base)?;
    std::fs::create_dir(&out).context("This lighting run already exists or could not be created.")?;
    let mut cam=Camera::default();
    cam.position=Vec3::new(17.,12.,23.);cam.target=Vec3::new(0.,2.,0.);
    let dir=(cam.target-cam.position).normalize();cam.yaw=dir.x.atan2(-dir.z);cam.pitch=dir.y.asin();
    let lamp=json!({"kind":"Point","range":32,"angle":110,"brightness":15,"color":"#ffe8bf","shadows":true,"face":"Bottom"});
    let world=json!({"gameId":"lighting-lab","spawns":[[-6,0.1,0]],"parts":[
        {"p":[0,-0.5,0],"s":[52,1,52],"color":"#999999","shape":1},
        {"p":[0,2.5,0],"s":[4,5,4],"color":"#be754b","shape":1},
        {"p":[6,2,0],"s":[4,4,4],"color":"#879ab8","shape":0,"metalness":0.8,"roughness":0.24},
        {"p":[0,7,-5],"s":[3,0.5,3],"alpha":0,"solid":false,"light":lamp}
    ]});
    let map=Arc::new(Map::read(&serde_json::to_vec(&world)?)?);
    let mut game=GameSession::offline(map,"Lighting Lab".into())?;
    let mut scene=Scene::load(assets,&game.physics.map,app.api.clone())?;
    let original=unsafe{lighting::ep_light_quality()};let mut results=Vec::new();
    for (name,quality,hour,kind,shadows) in [
        ("sun-clear",2,14.,"Off",false),("sun-shadow",2,14.,"Off",true),
        ("moon-clear",2,1.,"Off",false),("moon-shadow",2,1.,"Off",true),
        ("point-clear",2,1.,"Point",false),("point-shadow",2,1.,"Point",true),
        ("spot-clear",2,1.,"Spot",false),("spot-shadow",2,1.,"Spot",true),
        ("surface-clear",2,1.,"Surface",false),("surface-shadow",2,1.,"Surface",true),
        ("low",0,14.,"Point",true),("balanced",1,14.,"Point",true),("high",2,14.,"Point",true)
    ] {
        let map=Arc::make_mut(&mut game.physics.map);
        map.parts[1].extra.insert("castShadow".into(),json!(if kind=="Off"{shadows}else{true}));
        let l=map.parts[3].extra.get_mut("light").unwrap();l["kind"]=json!(kind);l["shadows"]=json!(shadows);
        unsafe{ep_light_override(quality);ep_reset_sky_adaptation();}
        let mut timings=Vec::new();
        for frame in 0..if matches!(name,"low"|"balanced"|"high"){32}else{4} {
            let start=Instant::now();
            unsafe {
                ep_begin(0x303030ff);
                ep_environment(cam.position.to_array().as_ptr(),cam.target.to_array().as_ptr(),hour,0.,0.,0.);
                ep_world(cam.position.to_array().as_ptr(),cam.target.to_array().as_ptr());
            }
            scene.render(&mut game,&cam,start,0.);
            unsafe{ep_world_end();ep_end();}
            if frame>=2{timings.push(start.elapsed());}
        }
        timings.sort();
        let ms=|v:Duration|v.as_secs_f64()*1000.;
        let path=out.join(format!("{name}.png"));
        unsafe{ep_capture(c(&path.to_string_lossy()).as_ptr());}
        ensure!(std::fs::metadata(path)?.len()>1000,"Missing lighting pixels");
        let mut grid=[0.0f32;4];unsafe{ep_light_voxel_info(grid.as_mut_ptr());}
        ensure!((quality==0 && grid[0]==0.) || (quality>0 && grid[0]>=32. && grid[3]>0.), "Voxel shadow field unavailable at {name}");
        results.push(json!({"case":name,"voxelGrid":grid,"frames":timings.len(),"medianMs":ms(timings[timings.len()/2]),"p95Ms":ms(timings[(timings.len()*95).div_ceil(100)-1])}));
    }
    // Follow an orbit in the shipped Crossroads geometry. Include presentation in each sample.
    let original_map=Arc::new(Map::read(&std::fs::read(assets.join("maps/crossroads.json"))?)?);
    let pivot=original_map.spawn()+Vec3::Y*4.;
    let mut crossroads=GameSession::offline(original_map,"Crossroads profile".into())?;
    let mut classic=Scene::load(assets,&crossroads.physics.map,app.api.clone())?;
    for (level,name) in [(0,"crossroads-low"),(1,"crossroads-balanced"),(2,"crossroads-high")]{
        unsafe{ep_light_override(level);}
        let mut times=Vec::new();
        for i in 0..40{
            let angle=i as f32/45.;cam.position=pivot+Vec3::new(angle.sin()*19.,8.,angle.cos()*19.);cam.target=pivot;
            let d=(pivot-cam.position).normalize();cam.yaw=d.x.atan2(-d.z);cam.pitch=d.y.asin();
            let start=Instant::now();
            unsafe{
                ep_begin(0x303030ff);ep_environment(cam.position.to_array().as_ptr(),cam.target.to_array().as_ptr(),14.,1./60.,0.,0.);
                ep_world(cam.position.to_array().as_ptr(),cam.target.to_array().as_ptr());
            }
            classic.render(&mut crossroads,&cam,start,1./60.);
            unsafe{ep_world_end();ep_end();}
            if i>=5{times.push(start.elapsed().as_secs_f64()*1000.);}
        }
        let capture = out.join(format!("{name}.png"));
        unsafe { ep_capture(c(&capture.to_string_lossy()).as_ptr()); }
        times.sort_by(f64::total_cmp);
        results.push(json!({"case":name,"parts":crossroads.physics.map.parts.len(),"frames":times.len(),"medianMs":times[times.len()/2],"p95Ms":times[(times.len()*95).div_ceil(100)-1]}));
    }
    let head_camera = check_head_camera(&mut game, &mut scene, &out)?;
    unsafe{ep_light_override(original);}
    std::fs::write(out.join("lighting.json"),serde_json::to_vec_pretty(&json!({"role":if studio{"Studio"}else{"Player"},"targetOs":std::env::consts::OS,"run":run.to_string(),"build":diagnostics::capture_commit(),
        "adapter":diagnostics::gpu_info(),"framebuffer":{"width":unsafe{raylib_sys::GetRenderWidth()},"height":unsafe{raylib_sys::GetRenderHeight()}},"cases":results,"headCamera":head_camera}))?)?;
    println!("Lighting diagnostics: {}",out.display());
    Ok(())
}

fn check_head_camera(game: &mut GameSession, scene: &mut Scene, out: &Path) -> Result<Value> {
    let mut camera = Camera::default();
    // Start above the floor so the detached head has open space below it.
    let start = [-14., 12., 3.];
    let spawn = [12., 0.2, 3.];
    let snapshot = |game: &mut GameSession, p: [f32; 3], dead: bool, revision: u64| {
        game.receive(json!({"type":"world","players":[
            {"id":"offline","p":p,"v":if dead {[6.,2.,0.]} else {[0.;3]},"revision":revision,
             "dead":dead,"health":if dead {0} else {100},"state":if p[1]>1. {"Fall"} else {"Idle"},"grounded":p[1]<=1.},
            {"id":"other","p":[18.,0.2,-10.],"health":100,"state":"Idle","grounded":true}
        ]}), Instant::now())
    };
    let sample = |game: &mut GameSession, scene: &mut Scene, cam: &mut Camera, name: &str, dead: bool| -> Result<Vec3> {
        let now = Instant::now();
        let players = game.render_players(now);
        let poses = scene.prepare_characters(game, &players, 1. / 60.);
        scene.follow_local_head(game, cam, &players, &poses);
        let local = players.iter().position(|p| p.id == "offline").context("Missing local character")?;
        let pose = poses[local].as_ref().context("Missing local pose")?;
        ensure!(matches!(pose, CharacterPose::Detached(_)) == dead, "Wrong camera subject at {name}");
        let head = scene.avatars.head_center(pose.bones());
        ensure!(head.distance(cam.target) < 0.001, "Camera missed the visible head at {name}");
        let viewport = glam::Vec2::new(800.,600.);
        let pixel = cam.project(head, viewport).context("Head is behind the camera")?;
        ensure!(pixel.distance(viewport * 0.5) < 0.01, "Head is off-center at {name}");
        let aim = cam.aim(400.,300.,800.,600.,false);
        ensure!(aim.dot((head-cam.position).normalize()) > 0.9999, "Cursor aim diverged at {name}");
        // Keep the pose fixed across buffer swaps so the readback shows this stage.
        for _ in 0..3 {
            unsafe {
                ep_begin(0x303030ff);
                ep_environment(cam.position.to_array().as_ptr(),cam.target.to_array().as_ptr(),14.,0.,0.,0.);
                ep_world(cam.position.to_array().as_ptr(),cam.target.to_array().as_ptr());
            }
            scene.render_prepared(game, cam, now, &players, &poses);
            unsafe { ep_world_end(); ep_end(); }
        }
        let file = out.join(format!("head-camera-{name}.png"));
        unsafe { ep_capture(c(&file.to_string_lossy()).as_ptr()); }
        ensure!(std::fs::metadata(file)?.len() > 1000, "Missing camera capture at {name}");
        Ok(head)
    };
    snapshot(game, start, false, 1)?;
    let alive = sample(game, scene, &mut camera, "alive", false)?;
    snapshot(game, start, true, 1)?;
    let released = sample(game, scene, &mut camera, "death", true)?;
    ensure!(alive.distance(released) < 0.01, "Camera jumped as the head detached");
    for _ in 0..90 { game.advance(1. / 60., camera.yaw, false, Instant::now()); }
    let fallen = sample(game, scene, &mut camera, "fallen", true)?;
    ensure!(released.y - fallen.y > 2., "Head did not fall away from the original character: {released:?} to {fallen:?}");
    snapshot(game, spawn, false, 2)?;
    let respawned = sample(game, scene, &mut camera, "respawn", false)?;
    ensure!(game.physics.debris_pose("offline").is_none(), "Old head survived respawn");
    ensure!(respawned.distance(Camera::rest_head(Vec3::from(spawn))) < 1., "Camera did not return to the new avatar");
    Ok(json!({"alive":alive.to_array(),"death":released.to_array(),"fallen":fallen.to_array(),
        "respawn":respawned.to_array(),"dropStuds":released.y-fallen.y,"respawnRevision":2}))
}
