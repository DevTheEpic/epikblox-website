use super::{panels::{glyph, image, Command}, Editor};
use crate::ui::{self, Frame, Rect, Theme};
use std::path::Path;
use Command::*;

const MENUS: &[(&str, f32, &[Command])] = &[
    ("File", 37., &[Save, Publish, Close]),
    ("Edit", 39., &[Undo, Redo, Cut, Copy, Paste, Duplicate, Delete, Rename, Group, Ungroup]),
    ("View", 45., &[Focus, Grid, Graphics]),
    ("Insert", 50., &[Part, Model, Folder, Tools, ServerScript, ClientScript, Sound, Lighting, Terrain, Sample]),
    ("Tools", 46., &[Select, Move, Scale, Rotate, Grid, Parent]),
    ("Test", 40., &[Preview, PreviewTwo]),
    ("Window", 67., &[Explorer, Properties, Toolbox, Output, SwitchDock]),
];
const FILE_ROW:&[&[Command]] = &[
    &[Save, Publish, Close], &[Undo, Redo], &[Cut, Copy, Paste, Duplicate, Delete],
    &[Preview, PreviewTwo], &[Explorer, Properties, Toolbox, Output],
];
const BUILD_ROW:&[&[Command]] = &[
    &[Select, Move, Scale, Rotate, Grid, Focus], &[Part, Model, Folder, Tools],
    &[Group, Ungroup, Parent], &[Terrain, Lighting, Sound, ServerScript, ClientScript, Sample],
];
impl Editor {
    pub(super) fn classic_toolbar(&mut self, f:&Frame, t:Theme, assets:&Path, pending:bool, enabled:bool) -> Option<Command> {
        let width=f.width as f32;
        let chrome=if t.bg==0x15171bff { t.panel } else { 0xeeeeecff };
        ui::fill(Rect::new(0.,0.,width,65.),chrome);
        let was_open=self.open_menu;
        let mut x=4.;
        for (index,&(name,w,_)) in MENUS.iter().enumerate(){
            let r=Rect::new(x,0.,w,20.);
            let hover=enabled && r.contains(f.mx,f.my);
            if hover {let _=ui::hit(r);}
            if hover || self.open_menu==Some(index){ui::fill(r,t.hover);}
            ui::label(x+5.,2.,14,w-5.,name,t.fg);
            if hover {
                if f.left!=0 {self.open_menu=if was_open==Some(index){None}else{Some(index)};ui::focus(0);}
                else if was_open.is_some(){self.open_menu=Some(index);}
            }
            x+=w;
        }
        let mut hint=None;
        for (row,groups) in [FILE_ROW,BUILD_ROW].into_iter().enumerate(){
            let y=21.+row as f32*22.;
            ui::fill(Rect::new(0.,y-1.,width,1.),t.line);
            let mut x=6.;
            for group in groups {
                for &cmd in *group {
                    let r=Rect::new(x,y,21.,20.);
                    let on=self.action_enabled(cmd,pending);
                    let hover=enabled && was_open.is_none() && self.open_menu.is_none() && r.contains(f.mx,f.my);
                    let selected=matches!(cmd,Select if self.tool==1)||matches!(cmd,Move if self.tool==super::gizmo::MOVE)
                        ||matches!(cmd,Scale if self.tool==super::gizmo::SCALE)||matches!(cmd,Rotate if self.tool==super::gizmo::ROTATE);
                    if hover || selected {ui::fill(r,t.hover);}
                    if hover {hint=Some(cmd);}
                    let color=if !on {t.muted} else {match cmd {
                        Preview=>0x42a356ff,PreviewTwo=>0x287344ff,Delete|Close=>0xad443eff,Move|Scale|Rotate=>0x2c789cff,
                        Folder|Tools=>0xa87f24ff,_=>0x38647eff,
                    }};
                    match cmd {
                        Folder=>image(assets,"Folder",x+3.,y+2.,16.),
                        Tools=>image(assets,"Tool",x+3.,y+2.,16.),
                        Lighting|Sound|ServerScript|ClientScript=>image(assets,cmd.label(),x+3.,y+2.,16.),
                        Focus=>image(assets,"Camera",x+3.,y+2.,16.),
                        _=>glyph(cmd.icon(),x+3.,y+2.,16.,color),
                    }
                    if enabled && was_open.is_none() && self.open_menu.is_none() && on && ui::hit(r) {self.command(cmd);ui::focus(0);}
                    x+=22.;
                }
                ui::fill(Rect::new(x+2.,y+3.,1.,14.),t.line);x+=7.;
            }
        }
        ui::fill(Rect::new(0.,64.,width,1.),t.line);
        hint
    }
    pub(super) fn classic_menu(&mut self,f:&Frame,t:Theme,pending:bool){
        let Some(index)=self.open_menu else{return;};
        if ui::key_pressed(256){self.open_menu=None;return;}
        let x=4.+MENUS[..index].iter().map(|m|m.1).sum::<f32>();
        let entries=MENUS[index].2;
        let h=entries.len() as f32*22.+4.;
        let menu=Rect::new(x,20.,176.,h);
        ui::panel(menu,t);
        for (i,&cmd) in entries.iter().enumerate(){
            let y=22.+i as f32*22.;
            let r=Rect::new(x+2.,y,172.,21.);
            let enabled=self.action_enabled(cmd,pending);
            let hover=r.contains(f.mx,f.my);
            if hover{ui::fill(r,t.hover);if enabled{let _=ui::hit(r);}}
            let name=if cmd==Graphics{format!("Graphics: {}",cmd.label())}else{cmd.label().into()};
            ui::label(x+9.,y+2.,15,155.,&name,if enabled{t.fg}else{t.muted});
            if hover&&f.left!=0{
                self.open_menu=None;
                if enabled{self.command(cmd);ui::focus(0);}
                return;
            }
        }
        if f.left!=0&&f.my>=20.&&!menu.contains(f.mx,f.my){self.open_menu=None;}
    }
    pub(super) fn command_line(&mut self,f:&Frame,t:Theme,pending:bool){
        let w=(f.width as f32*0.46).clamp(270.,540.);
        let y=f.height as f32-24.;
        ui::label(5.,y+3.,14,72.,"Command",t.fg);
        let field=Rect::new(77.,y,w-81.,21.);
        let active=ui::field(2911,field,&mut self.command_line,0,80);
        self.typing|=active;
        if active&&ui::key_pressed(257){
            let input=std::mem::take(&mut self.command_line);
            let cmd=MENUS.iter().flat_map(|m|m.2.iter().copied())
                .find(|cmd|cmd.label().eq_ignore_ascii_case(input.trim()));
            if let Some(cmd)=cmd.filter(|c|self.action_enabled(*c,pending)){
                self.command(cmd);
                ui::focus(0);
            }else if !input.trim().is_empty(){
                self.error=format!("Unknown or unavailable command: {}",input.trim());
            }
        }
    }
}
