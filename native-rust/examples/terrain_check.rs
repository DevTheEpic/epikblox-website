use epikblox_native::terrain::generate;
use sha2::{Digest, Sha256};
fn main() {
    let mut result = serde_json::Map::new();
    for seed in [42u32, 4294967295] {
        let t =
            generate(&serde_json::json!({"version":2,"size":3000,"cell":4,"seed":seed})).unwrap();
        let mut hash = Sha256::new();
        for height in t.heights {
            hash.update(if height == 0. { 0f32 } else { height }.to_le_bytes());
        }
        for material in t.materials {
            hash.update([match material.as_str() {
                "grass" => 0u8,
                "sand" => 1,
                _ => 2,
            }]);
        }
        result.insert(seed.to_string(), format!("{:x}", hash.finalize()).into());
    }
    println!("{}", serde_json::Value::Object(result));
}
