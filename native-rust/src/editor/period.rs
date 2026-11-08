use super::{Edit, Editor, gizmo, hierarchy::{id, items, SceneIndex}, panels::Command};
use crate::ui;
use glam::Vec3;
use serde_json::json;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Action {
    All, Lock, Unlock, Anchor, Turn, Tip, Up, Down, Smooth, Studs, Fill, Pick,
    PanLeft, PanRight, LookUp, LookDown, ZoomIn, ZoomOut, Extents,
    ClearStarter, Find, FullScreen, Browser, Colors, About, Help, Stats,
    Places, OpenModel, SaveModel,
}
impl Action {
    pub fn label(self) -> &'static str {
        use Action::*;
        match self {
            All=>"Select All", Lock=>"Lock", Unlock=>"Unlock All", Anchor=>"Anchor / Unanchor",
            Turn=>"Rotate 90°", Tip=>"Tilt 90°", Up=>"Move Up", Down=>"Move Down",
            Smooth=>"Smooth Surface", Studs=>"Studs and Inlets", Fill=>"Fill with Color", Pick=>"Pick Color",
            PanLeft=>"Pan Left", PanRight=>"Pan Right", LookUp=>"Tilt Up", LookDown=>"Tilt Down",
            ZoomIn=>"Zoom In", ZoomOut=>"Zoom Out", Extents=>"Zoom Extents",
            ClearStarter=>"Clear Tools in StarterPack", Find=>"Find in Explorer", FullScreen=>"Full Screen",
            Browser=>"Object Browser", Colors=>"Brick Colors", About=>"About Epikblox Studio", Help=>"Studio 2008 Reference",
            Stats=>"Engine Stats", Places=>"Start Page", OpenModel=>"Insert Model from File…", SaveModel=>"Save Selection as Model…",
        }
    }
}
impl Editor {
    pub(super) fn period_enabled(&self, a:Action, pending:bool) -> bool {
        use Action::*;
        match a {
            About|Help|Find|Stats|Browser|Colors|FullScreen|PanLeft|PanRight|LookUp|LookDown|ZoomIn|ZoomOut|Extents => true,
            SaveModel => !pending && self.editable_objects(),
            Pick => !pending && self.before["color"].is_string(),
            Lock|Anchor|Turn|Tip|Up|Down|Smooth|Studs|Fill => !pending && (self.before["s"].is_array() || self.selected.as_ref().is_some_and(|id|self.is_model(id))),
            _=>!pending,
        }
    }
    pub(super) fn period_command(&mut self, a:Action) {
        use Action::*;
        match a {
            Places=>self.command(Command::Close),
            Find=>{self.workspace.dock.explorer=true;ui::focus(2528);}
            Stats=>{
                self.workspace.dock.output=true;
                let world=&self.document["world"];
                self.status=format!("{} parts, {} models, {} scripts, {} sounds. Lighting {}.",
                    items(world,"parts").len(),items(world,"models").len(),items(world,"scripts").len(),
                    items(world,"sounds").len(),crate::display::lighting::quality_name());
            }
            FullScreen=>unsafe{raylib_sys::ToggleBorderlessWindowed()},
            About|Colors|Browser=>{self.period_panel=Some(a);}
            Help=>{
                #[cfg(windows)]
                if let Err(err)=self.open_period_guide(){self.error=err.to_string();}
                #[cfg(not(windows))]
                {self.period_panel=Some(About);}
            }
            OpenModel|SaveModel=>{
                if let Err(err)=self.model_file(a==SaveModel){self.error=err.to_string();}
            }
            PanLeft|PanRight|LookUp|LookDown|ZoomIn|ZoomOut|Extents=>{
                match a{
                    PanLeft=>self.camera.yaw-=0.17, PanRight=>self.camera.yaw+=0.17,
                    LookUp=>self.camera.pitch=(self.camera.pitch+0.14).min(1.48),
                    LookDown=>self.camera.pitch=(self.camera.pitch-0.14).max(-1.48),
                    ZoomIn|ZoomOut=>{
                        let step=(self.grid.max(1.)*4.).min(16.);
                        let delta=self.camera.forward()*if a==ZoomIn{step}else{-step};self.camera.position+=delta;
                    }
                    Extents=>{
                        let mut min=Vec3::splat(f32::INFINITY);
                        let mut max=Vec3::splat(f32::NEG_INFINITY);
                        for part in items(&self.document["world"],"parts"){
                            let (Ok(p),Ok(s))=(serde_json::from_value::<Vec3>(part["p"].clone()),serde_json::from_value::<Vec3>(part["s"].clone()))else{continue;};
                            min=min.min(p-s*0.5);max=max.max(p+s*0.5);
                        }
                        if min.is_finite(){self.camera.position=(min+max)*0.5-self.camera.forward()*(max-min).length().max(10.);}
                    }
                    _=>{}
                }
                self.camera.target=self.camera.position+self.camera.forward();
            }
            Pick=>{if let Some(color)=self.before["color"].as_str(){self.brush_color=color.to_owned();self.status=format!("Brush color {}",self.brush_color);}}
            _=>{
                self.commit_script_buffer();
                if !self.commit_form(){return;}
                if a==ClearStarter{
                    let before=self.document["world"]["starterTools"].clone();
                    if before!=json!([]){self.apply(Edit{id:"$starterTools".into(),before,after:json!([])},0);}
                    return;
                }
                if a==All{
                    let ids=items(&self.document["world"],"parts").iter()
                        .filter(|p|id(p)!="spawn" && id(p)!="baseplate" && p["locked"]!=true)
                        .map(|p|id(p).to_owned()).collect();
                    self.select_ids(ids);return;
                }
                let world=&self.document["world"];
                let scene=SceneIndex::new(world);
                let members=scene.descendants(&scene.roots(&self.selection_ids()));
                let (center,extent)=self.selection_pivot().unwrap_or((Vec3::ZERO,1.));
                let mut edits=Vec::new();
                for part in items(world,"parts"){
                    let key=id(part);
                    if key=="spawn" || key=="baseplate" || (a!=Unlock && (!members.contains(key) || part["locked"]==true)){continue;}
                    let mut after=part.clone();
                    match a{
                        Lock=>after["locked"]=json!(true), Unlock=>{if part["locked"]!=true{continue;}after["locked"]=json!(false);}
                        Anchor=>after["anchored"]=json!(part["anchored"]==false),
                        Smooth|Studs=>after["surface"]=json!(if a==Smooth{"smooth"}else{"studs"}),
                        Fill=>after["color"]=json!(self.brush_color),
                        Turn|Tip|Up|Down=>{
                            let (tool,axis,delta)=match a{
                                Turn=>(gizmo::ROTATE,1,std::f32::consts::FRAC_PI_2),
                                Tip=>(gizmo::ROTATE,0,std::f32::consts::FRAC_PI_2),
                                Up=>(gizmo::MOVE,1,self.grid.max(1.)), _=>(gizmo::MOVE,1,-self.grid.max(1.)),
                            };
                            let Some(moved)=gizmo::group_transform(part,tool,axis,delta,0.,center,extent) else{self.error="The selection would leave the editable world.".into();return;};
                            after=moved;
                        }
                        _=>return,
                    }
                    if after!=*part{edits.push(Edit{id:key.to_owned(),before:part.clone(),after});}
                }
                if !edits.is_empty(){self.apply_batch(edits,0);}
            }
        }
    }
    #[cfg(windows)]
    fn open_period_guide(&self)->anyhow::Result<()>{
        let path=std::env::current_exe()?.parent().ok_or_else(||anyhow::anyhow!("Missing runtime directory"))?.join("assets/studio/Studio-2008.html");
        anyhow::ensure!(path.is_file(),"The Studio reference file is missing.");
        std::process::Command::new("explorer.exe").arg(path).spawn()?;
        Ok(())
    }
    pub(super) fn period_overlay(&mut self,f:&ui::Frame,t:ui::Theme){
        let Some(panel)=self.period_panel else{return;};
        let w=(f.width as f32-24.).clamp(260.,460.);
        let x=(f.width as f32-w)*0.5;let y=74.;
        let r=ui::Rect::new(x,y,w,185.);
        ui::panel(r,t);
        super::panels::panel_title(ui::Rect::new(x,y,w,22.),panel.label(),t);
        let closed=ui::outline(2860,ui::Rect::new(x+w-60.,y+157.,52.,22.),"Close",true) || ui::key_pressed(256);
        if closed{self.period_panel=None;return;}
        if panel==Action::Browser{
            for(i,cmd)in [Command::InsertPart,Command::Model,Command::Folder,Command::ServerScript,Command::ClientScript,Command::Sound,Command::Lighting,Command::Tools].into_iter().enumerate(){
                let col=(i%2)as f32;let row=(i/2)as f32;
                let width=(w-26.)/2.;
                if ui::outline(2861+i as i32,ui::Rect::new(x+8.+col*(width+8.),y+30.+row*29.,width,24.),cmd.label(),self.action_enabled(cmd,self.busy)){
                    self.period_panel=None;self.command(cmd);
                }
            }
        }else if panel==Action::Colors{
            let colors=["#f2f3f3","#a3a2a5","#635f62","#1b2a35","#c4281c","#c470a0","#f5cd30","#da8541","#4b974b","#287f47","#0d69ac","#6e99ca","#a1c48c","#aa5500","#a05f35","#7b2e7e"];
            let cell=(w-24.)/8.;
            for(i,color)in colors.iter().enumerate(){
                let rect=ui::Rect::new(x+8.+(i%8)as f32*cell,y+33.+(i/8)as f32*35.,cell-3.,30.);
                ui::fill(rect,crate::map::parse_color(color,1.));
                if ui::hit(rect){self.brush_color=(*color).into();self.period_panel=None;self.status=format!("Brush color {color}. Select parts and choose Fill with Color.");}
            }
            ui::label(x+8.,y+113.,15,w-16.,&format!("Selected  {}",self.brush_color),t.fg);
        }else{
            ui::label(x+12.,y+34.,19,w-24.,"Epikblox Windows",t.fg);
            ui::label(x+12.,y+63.,15,w-24.,"Classic Studio · version 0.4.10",t.fg);
            ui::label(x+12.,y+92.,14,w-24.,"Toolbar artwork: Silk by Mark James (CC BY 2.5).",t.fg);
            #[cfg(windows)]
            if ui::outline(2877,ui::Rect::new(x+12.,y+123.,188.,25.),"Open Studio reference",true){let _=self.open_period_guide();}
        }
    }
}
