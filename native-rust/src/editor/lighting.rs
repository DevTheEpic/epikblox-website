// Text stays local to the inspector until a validated part edit is committed.
use crate::ui::{self, Rect, Theme};
use anyhow::{Result, bail, ensure};
use serde_json::{Value, json};

#[derive(Clone,Copy)]
pub(super) enum Field { Roughness, Metalness, Range, Brightness, Angle, Color }
use Field::*;

const FIELDS:[Field;6]=[Roughness,Metalness,Range,Brightness,Angle,Color];
impl Field {
    fn key(self)->&'static str {match self{
        Roughness=>"roughness",Metalness=>"metalness",Range=>"range",
        Brightness=>"brightness",Angle=>"angle",Color=>"color"
    }}
    fn label(self)->&'static str {match self {
        Roughness=>"Roughness",Metalness=>"Metalness",Range=>"Range",
        Brightness=>"Brightness",Angle=>"Cone angle",Color=>"Light color"
    }}
    fn bounds(self)->(f64,f64) {match self {
        Roughness|Metalness=>(0.,1.),Range=>(1.,128.),Brightness=>(0.,50.),Angle=>(5.,165.),Color=>unreachable!()
    }}
    fn is_material(self)->bool {matches!(self,Roughness|Metalness)}
    fn display(self,part:&Value)->String{
        let obj=if self.is_material(){part}else{&part["light"]};
        if matches!(self,Color){return obj[self.key()].as_str().unwrap_or("#ffffff").into();}
        let default=match self{Roughness=>0.68,Metalness=>0.,Range=>32.,Brightness=>5.,Angle=>70.,Color=>unreachable!()};
        obj[self.key()].as_f64().unwrap_or(default).to_string()
    }
    fn parse(self,text:&str)->Result<Value>{
        let text=text.trim();
        if matches!(self,Color){
            ensure!(text.len()==7 && text.starts_with('#') && text.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit),"Enter a light color such as #ffe0a8.");
            return Ok(json!(text.to_ascii_lowercase()));
        }
        let (low,high)=self.bounds();
        if let Some(n)=text.parse::<f64>().ok().filter(|v|v.is_finite() && (low..=high).contains(v)){
            return Ok(json!(n));
        }
        bail!("{} must be a number from {low} to {high}.",self.label())
    }
    fn next(self,text:&str)->String{
        if matches!(self,Color){
            const COLORS:[&str;6]=["#ffffff","#ffd1a1","#ff6655","#77ff99","#72b5ff","#bb88ff"];
            let index=COLORS.iter().position(|c|c.eq_ignore_ascii_case(text)).map_or(0,|i|(i+1)%COLORS.len());
            return COLORS[index].into();
        }
        let v=text.trim().parse::<f64>().unwrap_or(0.);
        let values:&[f64]=match self{
            Roughness=>&[0.15,0.35,0.55,0.68,0.88,1.],Metalness=>&[0.,0.25,0.5,0.75,1.],
            Range=>&[8.,16.,32.,64.,96.,128.],Brightness=>&[1.,3.,5.,10.,25.,50.],
            Angle=>&[20.,45.,70.,90.,120.,165.],Color=>unreachable!()
        };
        values.iter().find(|&&n|n>v).unwrap_or(&values[0]).to_string()
    }
}
#[derive(Default)]
pub(super) struct LightingFields {values:[String;6], original:[String;6]}
impl LightingFields {
    pub(super) fn reset(&mut self,part:&Value){
        self.values=FIELDS.map(|f|f.display(part));
        self.original.clone_from(&self.values);
    }
    pub(super) fn changed(&self)->bool {self.values!=self.original}
    pub(super) fn apply(&self,part:&mut Value)->Result<()>{
        for field in FIELDS{
            let i=field as usize;
            if self.values[i]==self.original[i]{continue;}
            if field.is_material(){part[field.key()]=field.parse(&self.values[i])?;}
            else if part["light"].is_object(){part["light"][field.key()]=field.parse(&self.values[i])?;}
        }
        Ok(())
    }
    // A click on the arrow still steps through the original presets.
    pub(super) fn row(&mut self,field:Field,r:Rect,t:Theme,enabled:bool)->(bool,bool){
        let i=field as usize;
        let label_width=(r.w*0.39).min(105.);
        let label=field.label();
        ui::label(r.x,r.y+5.,14,label_width-3.,label,t.fg);
        let input=Rect::new(r.x+label_width,r.y,r.w-label_width-31.,r.h);
        let active=if enabled {ui::field(2860+i as i32,input,&mut self.values[i],0,24)}else{
            ui::label(input.x+3.,input.y+5.,14,input.w-6.,&self.values[i],t.muted);false
        };
        let step=ui::outline(2880+i as i32,Rect::new(r.x+r.w-27.,r.y,27.,r.h),">",enabled);
        if step{self.values[i]=field.next(&self.values[i]);}
        (active,step || active && ui::key_pressed(257))
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn editing_lighting_keeps_legacy_fields_absent_and_validates_user_values(){
        let mut p=json!({"id":"beacon","light":{"kind":"Spot","range":32,"color":"#ffffff"}});
        let mut f=LightingFields::default();f.reset(&p);let before=p.clone();f.apply(&mut p).unwrap();assert_eq!(p,before);
        f.values[Range as usize]="47.5".into();f.values[Metalness as usize]="0.37".into();
        f.values[Color as usize]="#567ABC".into();f.apply(&mut p).unwrap();
        assert_eq!(p["light"]["range"],47.5);assert_eq!(p["metalness"],0.37);assert_eq!(p["light"]["color"],"#567abc");
        assert!(p.get("roughness").is_none());
        for invalid in ["NaN","129","0",""] {assert!(Range.parse(invalid).is_err());}
        for invalid in ["green","#fff","#55779g"]{assert!(Color.parse(invalid).is_err());}
    }
}
