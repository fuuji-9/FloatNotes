//! The fonts installed on this computer, for the font picker.

use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Family {
    pub name: String,
    /// CSS weights the family really has, lightest first.
    pub weights: Vec<u16>,
}

/// Every installed family by name, without the hidden system ones. Must be
/// called on the main thread, because macOS insists on it.
pub fn installed() -> Vec<Family> {
    let mut list = system::families();
    // "." marks internal fonts on macOS, "@" vertical text variants on Windows.
    list.retain(|f| !f.name.is_empty() && !f.name.starts_with(['.', '@']));
    for family in &mut list {
        family.weights.sort_unstable();
        family.weights.dedup();
        if family.weights.is_empty() {
            family.weights.push(400);
        }
        // Browsers thicken a font that has no bold of its own.
        if family.weights.iter().all(|w| *w < 600) {
            family.weights.push(700);
        }
    }
    list.sort_by_cached_key(|f| f.name.to_lowercase());
    list.dedup_by(|a, b| a.name == b.name);
    list
}

#[cfg(windows)]
mod system {
    use super::Family;
    use std::collections::HashMap;
    use windows::Win32::{
        Foundation::LPARAM,
        Graphics::Gdi::{
            EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, HDC, LOGFONTW, TEXTMETRICW,
        },
    };

    type Found = HashMap<String, Vec<u16>>;

    unsafe extern "system" fn each(
        font: *const LOGFONTW,
        _: *const TEXTMETRICW,
        _: u32,
        data: LPARAM,
    ) -> i32 {
        let found = &mut *(data.0 as *mut Found);
        let face = (*font).lfFaceName;
        let end = face.iter().position(|&c| c == 0).unwrap_or(face.len());
        let name = String::from_utf16_lossy(&face[..end]);
        let weight = ((*font).lfWeight.clamp(100, 900) as u16 + 50) / 100 * 100;
        found.entry(name).or_default().push(weight);
        1
    }

    fn enumerate(dc: HDC, face: &str, found: &mut Found) {
        let mut wanted = LOGFONTW {
            lfCharSet: DEFAULT_CHARSET,
            ..Default::default()
        };
        // The last slot stays 0 to end the string.
        for (slot, unit) in wanted.lfFaceName[..31].iter_mut().zip(face.encode_utf16()) {
            *slot = unit;
        }
        let data = LPARAM(found as *mut Found as isize);
        unsafe { EnumFontFamiliesExW(dc, &wanted, Some(each), data, 0) };
    }

    pub fn families() -> Vec<Family> {
        let dc = unsafe { GetDC(None) };
        // Without a name we get one style of each family, with a name all of them.
        let mut names = Found::new();
        enumerate(dc, "", &mut names);
        let list = names
            .into_keys()
            .map(|name| {
                let mut styles = Found::new();
                enumerate(dc, &name, &mut styles);
                let weights = styles.into_values().flatten().collect();
                Family { name, weights }
            })
            .collect();
        unsafe { ReleaseDC(None, dc) };
        list
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::Family;
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSFontManager;
    use objc2_foundation::{NSArray, NSNumber};

    /// NSFontManager's 0 to 15 scale, where 5 is regular and 9 is bold.
    fn css_weight(weight: isize) -> u16 {
        match weight {
            ..=1 => 100,
            2 => 200,
            3 | 4 => 300,
            5 => 400,
            6 | 7 => 500,
            8 => 600,
            9 => 700,
            10 | 11 => 800,
            _ => 900,
        }
    }

    pub fn families() -> Vec<Family> {
        MainThreadMarker::new().map(families_on).unwrap_or_default()
    }

    pub fn families_on(mtm: MainThreadMarker) -> Vec<Family> {
        // SAFETY: plain queries on the shared manager, on the main thread. Each
        // member is documented as [name, style, weight, traits].
        unsafe {
            let manager = NSFontManager::sharedFontManager(mtm);
            manager
                .availableFontFamilies()
                .iter()
                .map(|name| {
                    let mut weights = Vec::new();
                    if let Some(members) = manager.availableMembersOfFontFamily(&name) {
                        for member in members.iter() {
                            let member: &NSArray = &member;
                            if member.count() < 3 {
                                continue;
                            }
                            if let Ok(weight) = member.objectAtIndex(2).downcast::<NSNumber>() {
                                weights.push(css_weight(weight.integerValue()));
                            }
                        }
                    }
                    Family {
                        name: name.to_string(),
                        weights,
                    }
                })
                .collect()
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    #[test]
    fn finds_helvetica_neue_with_its_weights() {
        // SAFETY: tests run off the main thread, but nothing else uses AppKit.
        let mtm = unsafe { objc2::MainThreadMarker::new_unchecked() };
        let list = super::system::families_on(mtm);
        let found = list.iter().find(|f| f.name == "Helvetica Neue");
        let weights = &found.expect("Helvetica Neue").weights;
        assert!(weights.contains(&300) && weights.contains(&400) && weights.contains(&700));
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn finds_arial_with_its_weights() {
        let list = installed();
        let arial = list.iter().find(|f| f.name == "Arial").expect("Arial");
        assert!(arial.weights.contains(&400) && arial.weights.contains(&700));
        assert!(list.iter().all(|f| !f.name.starts_with('@')));
    }
}
