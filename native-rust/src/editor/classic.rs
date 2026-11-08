use super::{panels::{glyph, image, Command}, period::Action, Editor};
use crate::ui::{self, Frame, Rect, Theme};
use std::path::Path;
use Command::*;
use Action as A;

#[derive(Clone,Copy)]
enum Entry { Item(Command), Group(&'static str,&'static [Entry]) }
use Entry::{Item as I,Group as G};
const TEST:&[Entry]=&[I(Preview),I(PreviewTwo)];
const CAMERA:&[Entry]=&[I(Classic(A::PanLeft)),I(Classic(A::PanRight)),I(Classic(A::LookUp)),I(Classic(A::LookDown)),I(Classic(A::ZoomIn)),I(Classic(A::ZoomOut)),I(Focus),I(Classic(A::Extents))];
const MENUS:&[(&str,f32,&[Entry])]=&[
    ("File",35.,&[I(Classic(A::Places)),I(Save),I(Classic(A::SaveModel)),I(Publish),I(Close)]),
    ("Edit",37.,&[I(Undo),I(Redo),I(Cut),I(Copy),I(Paste),I(Delete),I(Classic(A::All)),I(Duplicate),I(Classic(A::Find)),I(Rename),I(Classic(A::Lock)),I(Classic(A::Unlock))]),
    ("View",42.,&[I(Explorer),I(Properties),I(Output),I(Classic(A::Places)),I(Toolbox),I(Classic(A::FullScreen)),I(SwitchDock)]),
    ("Insert",46.,&[I(Classic(A::OpenModel)),I(Classic(A::Browser)),I(InsertPart),I(Model),I(Folder),I(Tools),I(Classic(A::ClearStarter)),I(ServerScript),I(ClientScript),I(Sound),I(Lighting),I(Sample)]),
    ("Format",53.,&[I(Classic(A::Turn)),I(Classic(A::Tip)),G("Camera Positioning",CAMERA),I(Group),I(Ungroup),I(Parent),I(Classic(A::Anchor)),I(Classic(A::Colors)),I(Classic(A::Fill)),I(Classic(A::Smooth)),I(Classic(A::Studs))]),
    ("Tools",43.,&[G("Test",TEST),I(Select),I(Move),I(Scale),I(Rotate),I(Grid),I(Classic(A::Stats)),I(Graphics),I(Terrain)]),
    ("Window",61.,&[I(Explorer),I(Properties),I(Output),I(Toolbox),I(SwitchDock)]),
    ("Help",40.,&[I(Classic(A::About)),I(Classic(A::Help)),I(Classic(A::Browser))]),
];
const FILE_ROW:&[&[Command]]=&[
    &[Classic(A::Places),Classic(A::OpenModel),Save,Publish],
    &[Cut,Copy,Paste], &[Undo,Redo], &[Group,Ungroup],
    &[Classic(A::Turn),Classic(A::Tip),Classic(A::Up),Classic(A::Down)],
    &[Preview,PreviewTwo], &[Explorer,Properties,Output,Toolbox],
];
const BUILD_ROW:&[&[Command]]=&[
    &[Select,Move,Scale,Rotate], &[Classic(A::Lock),Classic(A::Anchor)],
    &[Classic(A::Fill),Classic(A::Pick),Classic(A::Colors)],
    &[Classic(A::Smooth),Classic(A::Studs)], &[Classic(A::PanLeft),Classic(A::PanRight),Classic(A::LookUp),Classic(A::LookDown),Classic(A::ZoomIn),Classic(A::ZoomOut),Focus,Classic(A::Extents)],
    &[Grid,InsertPart,ServerScript,Sample]
];
fn find_command(entries:&[Entry],name:&str)->Option<Command>{
    entries.iter().find_map(|e|match e{I(c) if c.label().eq_ignore_ascii_case(name)=>Some(*c),G(_,items)=>find_command(items,name),_=>None})
}
fn toolbar_art(c:Command)->Option<&'static str>{
    Some(match c{
        Classic(A::Places)=>"house",Classic(A::OpenModel)=>"folder",Save=>"disk",Publish=>"world_go",
        Cut=>"cut",Copy=>"page_copy",Paste=>"paste_plain",Undo=>"arrow_undo",Redo=>"arrow_redo",
        Group=>"group",Ungroup=>"group_delete",Classic(A::Turn)=>"shape_rotate_clockwise",Classic(A::Tip)=>"shape_rotate_anticlockwise",
        Classic(A::Up)=>"arrow_up",Classic(A::Down)=>"arrow_down",PreviewTwo=>"group_go",Explorer=>"application_side_tree",
        Properties=>"application_form",Output=>"application_xp_terminal",Toolbox=>"box",Select=>"cursor",Move=>"arrow_inout",
        Scale=>"shape_handles",Rotate=>"arrow_rotate_clockwise",Classic(A::Lock)=>"lock",Classic(A::Anchor)=>"anchor",
        Classic(A::Fill)=>"paintcan",Classic(A::Pick)=>"color_wheel",Classic(A::Colors)=>"color_swatch",
        Classic(A::Smooth)=>"shape_square",Classic(A::Studs)=>"brick",Classic(A::PanLeft)=>"arrow_left",
        Classic(A::PanRight)=>"arrow_right",Classic(A::LookUp)=>"arrow_up",Classic(A::LookDown)=>"arrow_down",
        Classic(A::ZoomIn)=>"zoom_in",Classic(A::ZoomOut)=>"zoom_out",Focus=>"camera",Classic(A::Extents)=>"zoom",
        Grid=>"shape_align_center",InsertPart=>"brick_add",ServerScript=>"script",Sample=>"flag_green",_=>return None,
    })
}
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
                if f.left!=0 {self.open_submenu=None;self.open_menu=if was_open==Some(index){None}else{Some(index)};ui::focus(0);}
                else if was_open.is_some() && was_open!=Some(index){self.open_submenu=None;self.open_menu=Some(index);}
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
                    if let Some(icon)=toolbar_art(cmd){
                        image(assets,&format!("silk/{icon}"),x+3.,y+2.,16.);
                    }else{glyph(cmd.icon(),x+3.,y+2.,16.,color);}
                    if enabled && was_open.is_none() && self.open_menu.is_none() && on && ui::hit(r) {ui::focus(0);self.command(cmd);}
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
        if ui::key_pressed(256){self.open_menu=None;self.open_submenu=None;return;}
        let entries=MENUS[index].2;
        let x=4.+MENUS[..index].iter().map(|m|m.1).sum::<f32>();
        let width=218.;
        let first=Rect::new(x,20.,width,entries.len() as f32*21.+4.);
        let draw=|entries:&[Entry],rect:Rect,highlight:Option<usize>|{
            ui::panel(rect,t);let mut hovered=None;
            for(i,entry)in entries.iter().enumerate(){
                let y=rect.y+2.+i as f32*21.;
                let row=Rect::new(rect.x+2.,y,rect.w-4.,21.);
                let (label,on)=match entry{I(c)=>(c.label(),self.action_enabled(*c,pending)),G(name,_)=>(*name,true)};
                if row.contains(f.mx,f.my){hovered=Some(i);if on{let _=ui::hit(row);}}
                if hovered==Some(i) || highlight==Some(i){ui::fill(row,t.hover);}
                ui::label(row.x+6.,y+2.,14,row.w-21.,label,if on{t.fg}else{t.muted});
                if matches!(entry,G(..)){ui::label(row.x+row.w-14.,y+2.,14,13.,"›",t.fg);}
            }
            hovered
        };
        let first_hover=draw(entries,first,self.open_submenu);
        let sub_index=first_hover.or(self.open_submenu).filter(|&i|matches!(entries[i],G(..)));
        let mut chosen=first_hover.and_then(|i|if let I(c)=entries[i]{Some(c)}else{None});
        let mut in_menu=first.contains(f.mx,f.my);
        if let Some(i)=sub_index{
            if let G(_,children)=entries[i]{
                let sx=if x+2.*width<=f.width as f32{x+width-1.}else{(x-width+1.).max(0.)};
                let submenu=Rect::new(sx,20.+i as f32*21.,width,children.len() as f32*21.+4.);
                in_menu|=submenu.contains(f.mx,f.my);
                if let Some(j)=draw(children,submenu,None){if let I(c)=children[j]{chosen=Some(c);}}
            }
        }
        self.open_submenu=sub_index;
        if f.left!=0{
            if let Some(c)=chosen{
                self.open_menu=None;self.open_submenu=None;
                if self.action_enabled(c,pending){ui::focus(0);self.command(c);}
            }else if !in_menu && f.my>=20.{self.open_menu=None;self.open_submenu=None;}
        }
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
            let cmd=MENUS.iter().find_map(|m|find_command(m.2,input.trim()));
            if let Some(cmd)=cmd.filter(|c|self.action_enabled(*c,pending)){
                self.command(cmd);
                ui::focus(0);
            }else if !input.trim().is_empty(){
                self.error=format!("Unknown or unavailable command: {}",input.trim());
            }
        }
    }
}
