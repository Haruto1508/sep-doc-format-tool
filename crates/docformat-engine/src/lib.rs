mod archive;
mod audit;
mod edit;
mod insert;
mod plan;
mod xml;

pub fn process(job: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    match job {
        "new" => insert::blank(),
        "block" => insert::block(bytes),
        "pack" => archive::pack(bytes),
        "unpack" => archive::unpack(bytes),
        "audit" => audit::check(&serde_json::from_slice(bytes).map_err(|e| e.to_string())?),
        "plan" => plan::plan(bytes),
        "edit" => edit::apply(bytes),
        "xml" => xml::parse(bytes),
        _ => Err("Thao tác DOCX không hợp lệ.".into()),
    }
}
