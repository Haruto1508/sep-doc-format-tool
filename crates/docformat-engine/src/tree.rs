use serde_json::{json, Value as V};
pub fn list(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
pub fn kids(v: &V) -> &[V] {
    list(&v["children"])
}
pub fn children(v: &mut V) -> &mut Vec<V> {
    v["children"].as_array_mut().expect("XML element")
}
pub fn tag(v: &V) -> &str {
    v["name"].as_str().unwrap_or_default()
}
pub fn attr<'a>(v: &'a V, k: &str) -> &'a str {
    v["attrs"][k].as_str().unwrap_or_default()
}
pub fn child<'a>(v: &'a V, k: &str) -> &'a V {
    kids(v).iter().find(|x| tag(x) == k).unwrap_or(&V::Null)
}
pub fn find<'a>(v: &'a V, k: &str) -> Option<&'a V> {
    if tag(v) == k {
        return Some(v);
    }
    kids(v).iter().find_map(|n| find(n, k))
}
pub fn has(v: &V, k: &str) -> bool {
    find(v, k).is_some()
}
pub fn val<'a>(v: &'a V, k: &str) -> &'a str {
    attr(child(v, k), "w:val")
}
pub fn elem(k: &str, attrs: V, c: Vec<V>) -> V {
    json!({"name":k,"attrs":attrs,"type":"element","children":c})
}
pub fn text(n: &V) -> String {
    kids(n).iter().filter_map(|p| p["text"].as_str()).collect()
}
pub fn pos<'a>(v: &'a V, path: &[usize]) -> &'a V {
    let mut n = v;
    for i in path {
        n = &n["children"][*i];
    }
    n
}
pub fn pos_mut<'a>(v: &'a mut V, path: &[usize]) -> &'a mut V {
    let mut n = v;
    for i in path {
        n = &mut n["children"][*i];
    }
    n
}
pub fn fragment(s: &str) -> Result<V, String> {
    let mut tree = crate::xml::tree(s.as_bytes())?;
    Ok(tree["children"][0].take())
}
pub fn merge(dst: &mut V, source: &V) {
    if let Some(obj) = source.as_object() {
        for (k, v) in obj {
            if v.is_object() && dst[k].is_object() {
                merge(&mut dst[k], v)
            } else {
                dst[k] = v.clone()
            }
        }
    }
}
pub fn serialize(n: &V) -> Vec<u8> {
    fn write(n: &V, out: &mut String) {
        match n["type"].as_str().unwrap_or_default() {
            "text" => out.push_str(&quick_xml::escape::escape(
                n["text"].as_str().unwrap_or_default(),
            )),
            "raw" => out.push_str(n["raw"].as_str().unwrap_or_default()),
            "root" => {
                out.push_str(n["declaration"].as_str().unwrap_or_default());
                for c in kids(n) {
                    write(c, out)
                }
            }
            _ => {
                out.push('<');
                out.push_str(tag(n));
                if let Some(attrs) = n["attrs"].as_object() {
                    for (k, v) in attrs {
                        out.push(' ');
                        out.push_str(k);
                        out.push_str("=\"");
                        out.push_str(&quick_xml::escape::escape(v.as_str().unwrap_or_default()));
                        out.push('"');
                    }
                }
                if kids(n).is_empty() {
                    out.push_str("/>")
                } else {
                    out.push('>');
                    for c in kids(n) {
                        write(c, out)
                    }
                    out.push_str("</");
                    out.push_str(tag(n));
                    out.push('>');
                }
            }
        }
    }
    let mut out = String::new();
    write(n, &mut out);
    out.into_bytes()
}
