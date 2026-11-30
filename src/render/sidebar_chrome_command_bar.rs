//! Command-bar assets share the ordinary side archive and87F6CC converter.

use super::*;

pub struct CommandBarArt<T> {
    pub spacer: Option<T>,
    pub left_cap: [Option<T>; 3],
    pub right_cap: Option<T>,
    pub background: Option<T>,
    pub fullscreen: Option<T>,
    pub buttons: [[Option<T>; 2]; 11],
    pub slots: [Vec<Option<usize>>; 2],
}

impl<T> CommandBarArt<T> {
    pub fn entries(&self) -> impl Iterator<Item = &T> {
        self.spacer
            .iter()
            .chain(self.left_cap.iter().flatten())
            .chain(self.right_cap.iter())
            .chain(self.background.iter())
            .chain(self.fullscreen.iter())
            .chain(self.buttons.iter().flatten().flatten())
    }
    pub fn map<U>(&self, mut f: impl FnMut(&T) -> U) -> CommandBarArt<U> {
        CommandBarArt {
            spacer: self.spacer.as_ref().map(&mut f),
            left_cap: self
                .left_cap
                .each_ref()
                .map(|entry| entry.as_ref().map(&mut f)),
            right_cap: self.right_cap.as_ref().map(&mut f),
            background: self.background.as_ref().map(&mut f),
            fullscreen: self.fullscreen.as_ref().map(&mut f),
            buttons: self
                .buttons
                .each_ref()
                .map(|frames| frames.each_ref().map(|entry| entry.as_ref().map(&mut f))),
            slots: self.slots.clone(),
        }
    }
}

pub(super) fn load(
    route: SidebarSideRoute<'_>,
    palette: &Palette,
    theme: SidebarTheme,
) -> CommandBarArt<RenderedChromeEntry> {
    let render = |name: &str, frame| route.render(name, palette, frame);
    // The bar's pictures, as the built-in `veraui_default.ini` names them
    // (`[Bar] Rail=`, `LeftCap=`, `RightCap=`, `Slot=`).
    let piece = |key, frame| render(built_in_name("Bar", key, theme)?, frame);
    // InitSideMixFiles534FA0 loads UIMD.INI before674650 installs ButtonList.
    let ini = route
        .asset_manager
        .get_ref("UIMD.INI")
        .and_then(|bytes| crate::rules::ini_parser::IniFile::from_bytes(bytes).ok());
    let slots = ["AdvancedCommandBar", "MultiplayerAdvancedCommandBar"].map(|section| {
        ini.as_ref()
            .and_then(|ini| ini.section(section))
            .map(crate::ui::sidebar::command_bar::read_button_list)
            .unwrap_or_default()
    });
    CommandBarArt {
        spacer: piece("Rail", 0),
        left_cap: std::array::from_fn(|i| piece("LeftCap", i)),
        right_cap: piece("RightCap", 0),
        background: piece("Slot", 0),
        fullscreen: cfg!(all(feature = "wasm", target_arch = "wasm32", target_os = "unknown"))
            .then(|| fullscreen_glyph(theme)),
        // TabClass::LoadSHPs @ 0x006D02B0 loads Button00..Button24.SHP
        // (FreeSHPs @ 0x006D0270 frees them), indexed by command; only the
        // 11 command names (6CFCC0) can take a slot, so 11..24 never draw.
        buttons: std::array::from_fn(|id| {
            std::array::from_fn(|frame| render(&format!("Button{id:02}.SHP"), frame))
        }),
        slots,
    }
}

/// Newly authored indexed glyph following the approved outward four-corner
/// silhouette. Draw it over the active side's decoded BTTNBKGD.SHP, so no
/// retail plate or palette bytes ship with the extension. One glyph serves
/// both enter and exit; controller state never selects different art.
fn fullscreen_glyph(theme: SidebarTheme) -> RenderedChromeEntry {
    const W: usize = 22;
    const H: usize = 15;
    const CORNER: [[u8; 6]; 5] = [
        [0, 0, 2, 2, 2, 1],
        [0, 3, 3, 2, 1, 0],
        [2, 3, 2, 0, 0, 0],
        [2, 2, 1, 0, 0, 0],
        [1, 2, 0, 0, 0, 0],
    ];
    let colors: [[u8; 4]; 4] = match theme {
        SidebarTheme::Allied => [
            [0, 0, 0, 0],
            [29, 85, 140, 255],
            [61, 151, 227, 255],
            [132, 216, 253, 255],
        ],
        SidebarTheme::Soviet | SidebarTheme::Yuri => [
            [0, 0, 0, 0],
            [130, 77, 8, 255],
            [218, 148, 34, 255],
            [255, 216, 111, 255],
        ],
    };
    let mut indices = vec![0; W * H];
    for (y, row) in CORNER.iter().enumerate() {
        for (x, &shade) in row.iter().enumerate() {
            for py in [y, H - 1 - y] {
                for px in [x, W - 1 - x] {
                    indices[py * W + px] = shade;
                }
            }
        }
    }
    let rgba = indices
        .iter()
        .flat_map(|&i| colors[usize::from(i)])
        .collect();
    RenderedChromeEntry {
        rgba,
        indices,
        width: W as u32,
        height: H as u32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fullscreen_glyph_has_four_open_corners_and_side_colors() {
        let blue = fullscreen_glyph(SidebarTheme::Allied);
        let gold = fullscreen_glyph(SidebarTheme::Soviet);
        let yuri = fullscreen_glyph(SidebarTheme::Yuri);
        let (w, h) = (blue.width as usize, blue.height as usize);
        let index = |x, y| y * w + x;
        assert_eq!((w, h), (22, 15));
        assert_eq!(blue.indices, gold.indices);
        assert_eq!(gold.rgba, yuri.rgba);
        assert_ne!(blue.rgba, gold.rgba);
        for y in [1, h - 2] {
            for x in [1, w - 2] {
                let i = index(x, y) * 4;
                assert_eq!(blue.rgba[i + 3], 255);
                assert!(blue.rgba[i + 2] > blue.rgba[i]);
                assert!(gold.rgba[i] > gold.rgba[i + 2]);
            }
        }
        for (x, y) in [(w / 2, 0), (0, h / 2), (w / 2, h / 2)] {
            assert_eq!(blue.rgba[index(x, y) * 4 + 3], 0);
        }
    }
}
