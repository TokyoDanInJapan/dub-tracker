use dubtracker_engine::{
    contract::param_id,
    song::{key_id, target_key},
};
fn main() {
    for id in 0..=65535u32 {
        if let Some((ch, slot, i)) = param_id::decode_insert_param_id(id) {
            assert_eq!(param_id::insert_param_id(ch, slot, i), Some(id));
            let key = target_key(id as u16).unwrap();
            assert_eq!(key_id(key), id as u16);
            println!("{id} {ch} {slot} {i} {key}");
        }
    }
    for id in [u32::MAX, 8192 + 65536, 12288] {
        assert!(param_id::decode_insert_param_id(id).is_none());
    }
}
