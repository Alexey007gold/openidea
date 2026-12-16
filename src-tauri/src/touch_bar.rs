use serde::{Deserialize, Serialize};
use specta::Type;

pub const TOUCH_BAR_EVENT: &str = "openidea://touch-bar";

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TouchBarButton {
    pub id: String,
    pub title: String,
    pub symbol: Option<String>,
    pub show_title: bool,
    pub enabled: bool,
    pub highlighted: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum TouchBarSpace {
    Small,
    Large,
    Flexible,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TouchBarScrubber {
    pub id: String,
    pub items: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TouchBarItem {
    Button(TouchBarButton),
    Space { size: TouchBarSpace },
    Scrubber(TouchBarScrubber),
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TouchBarLayout {
    pub items: Vec<TouchBarItem>,
    pub centered: bool,
}

#[derive(Clone, Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TouchBarPress {
    pub id: String,
    pub index: Option<u32>,
}

#[cfg(any(target_os = "macos", test))]
fn same_structure(current: &TouchBarLayout, next: &TouchBarLayout) -> bool {
    current.centered == next.centered
        && current.items.len() == next.items.len()
        && current.items.iter().zip(&next.items).all(|pair| match pair {
            (TouchBarItem::Button(a), TouchBarItem::Button(b)) => {
                a.id == b.id && a.title == b.title && a.symbol == b.symbol && a.show_title == b.show_title
            }
            (a, b) => a == b,
        })
}

#[cfg(target_os = "macos")]
pub use native::{forget, set};

#[cfg(target_os = "macos")]
mod native {
    use super::{
        TOUCH_BAR_EVENT, TouchBarButton, TouchBarItem, TouchBarLayout, TouchBarPress, TouchBarScrubber, TouchBarSpace,
        same_structure,
    };
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{ClassType, DefinedClass, MainThreadMarker, MainThreadOnly, Message, define_class, msg_send, sel};
    use objc2_app_kit::{
        NSButtonTouchBarItem, NSColor, NSCustomTouchBarItem, NSGroupTouchBarItem, NSImage, NSScrubber,
        NSScrubberDataSource, NSScrubberDelegate, NSScrubberFlowLayout, NSScrubberFlowLayoutDelegate,
        NSScrubberItemView, NSScrubberMode, NSScrubberSelectionStyle, NSScrubberTextItemView, NSTextField, NSTouchBar,
        NSTouchBarItem, NSTouchBarItemIdentifierFixedSpaceLarge, NSTouchBarItemIdentifierFixedSpaceSmall,
        NSTouchBarItemIdentifierFlexibleSpace, NSView,
    };
    use objc2_foundation::{NSArray, NSInteger, NSRect, NSSet, NSSize, NSString, NSUInteger, ns_string};
    use std::{cell::RefCell, collections::HashMap, ffi::c_void};
    use tauri::{Emitter, WebviewWindow};

    const SCRUBBER_ITEM: &str = "openidea.scrubber.text";
    const GROUP: &str = "openidea.group";

    fn emit(window: &WebviewWindow, id: &str, index: Option<u32>) {
        let press = TouchBarPress { id: id.to_owned(), index };
        if let Err(e) = window.emit_to(window.label(), TOUCH_BAR_EVENT, press) {
            tracing::warn!("failed to deliver touch bar press {id}: {e}");
        }
    }

    struct Press {
        window: WebviewWindow,
        id: String,
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "OpenIdeaTouchBarPress"]
        #[ivars = Press]
        struct Target;

        unsafe impl NSObjectProtocol for Target {}

        impl Target {
            #[unsafe(method(press:))]
            fn press(&self, _sender: Option<&AnyObject>) {
                emit(&self.ivars().window, &self.ivars().id, None);
            }
        }
    );

    impl Target {
        fn new(press: Press, mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(press);
            unsafe { msg_send![super(this), init] }
        }
    }

    struct Entries {
        window: WebviewWindow,
        id: String,
        titles: Vec<Retained<NSString>>,
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "OpenIdeaTouchBarScrubber"]
        #[ivars = Entries]
        struct Source;

        unsafe impl NSObjectProtocol for Source {}

        unsafe impl NSScrubberDataSource for Source {
            #[unsafe(method(numberOfItemsForScrubber:))]
            fn number_of_items(&self, _scrubber: &NSScrubber) -> NSInteger {
                self.ivars().titles.len() as NSInteger
            }

            #[unsafe(method_id(scrubber:viewForItemAtIndex:))]
            fn view_for_item(&self, scrubber: &NSScrubber, index: NSInteger) -> Retained<NSScrubberItemView> {
                let mtm = self.mtm();
                let view = unsafe { scrubber.makeItemWithIdentifier_owner(&NSString::from_str(SCRUBBER_ITEM), None) }
                    .unwrap_or_else(|| Retained::into_super(NSScrubberTextItemView::new(mtm)));
                if let (Some(text), Some(title)) =
                    (view.downcast_ref::<NSScrubberTextItemView>(), self.ivars().titles.get(index as usize))
                {
                    text.setTitle(title);
                }
                view
            }
        }

        unsafe impl NSScrubberDelegate for Source {
            #[unsafe(method(scrubber:didSelectItemAtIndex:))]
            fn did_select(&self, _scrubber: &NSScrubber, index: NSInteger) {
                if let Ok(index) = u32::try_from(index) {
                    emit(&self.ivars().window, &self.ivars().id, Some(index));
                }
            }
        }

        unsafe impl NSScrubberFlowLayoutDelegate for Source {
            #[unsafe(method(scrubber:layout:sizeForItemAtIndex:))]
            fn size_for_item(
                &self,
                _scrubber: &NSScrubber,
                _layout: &NSScrubberFlowLayout,
                index: NSInteger,
            ) -> NSSize {
                let width = self.ivars().titles.get(index as usize).map_or(50.0, |title| {
                    NSTextField::labelWithString(title, self.mtm()).fittingSize().width * 1.2 + 24.0
                });
                NSSize::new(width, 30.0)
            }
        }
    );

    impl Source {
        fn new(entries: Entries, mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(entries);
            unsafe { msg_send![super(this), init] }
        }
    }

    struct Bar {
        layout: TouchBarLayout,
        touch_bar: Retained<NSTouchBar>,
        buttons: Vec<(usize, Retained<NSButtonTouchBarItem>)>,
        _targets: Vec<Retained<Target>>,
        _sources: Vec<Retained<Source>>,
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "OpenIdeaTouchBarWatcher"]
        #[ivars = String]
        struct Watcher;

        unsafe impl NSObjectProtocol for Watcher {}

        impl Watcher {
            #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
            fn observe(
                &self,
                _key_path: Option<&NSString>,
                object: Option<&AnyObject>,
                _change: Option<&AnyObject>,
                _context: *mut c_void,
            ) {
                if let Some(view) = object.and_then(|object| object.downcast_ref::<NSView>()) {
                    reclaim(self.ivars(), view);
                }
            }
        }
    );

    impl Watcher {
        fn new(label: String, mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(label);
            unsafe { msg_send![super(this), init] }
        }
    }

    type Watched = (Retained<NSView>, Retained<Watcher>);

    thread_local! {
        static BARS: RefCell<HashMap<String, Bar>> = RefCell::default();
        static WATCHERS: RefCell<HashMap<String, Watched>> = RefCell::default();
    }

    fn reclaim(label: &str, view: &NSView) {
        BARS.with(|bars| {
            let Ok(bars) = bars.try_borrow() else { return };
            let Some(bar) = bars.get(label) else { return };
            let shown = view.touchBar();
            if shown.as_deref().is_none_or(|shown| !std::ptr::eq(shown, &*bar.touch_bar)) {
                view.setTouchBar(Some(&bar.touch_bar));
            }
        });
    }

    fn watch(label: &str, view: &NSView, mtm: MainThreadMarker) {
        WATCHERS.with_borrow_mut(|watchers| {
            if watchers.contains_key(label) {
                return;
            }
            let watcher = Watcher::new(label.to_owned(), mtm);
            let observer: &AnyObject = &watcher;
            unsafe {
                let _: () = msg_send![
                    view,
                    addObserver: observer,
                    forKeyPath: ns_string!("touchBar"),
                    options: 0 as NSUInteger,
                    context: std::ptr::null_mut::<c_void>()
                ];
            }
            watchers.insert(label.to_owned(), (view.retain(), watcher));
        });
    }

    pub fn set(window: &WebviewWindow, layout: TouchBarLayout) -> tauri::Result<()> {
        let owner = window.clone();
        window.with_webview(move |webview| {
            let Some(mtm) = MainThreadMarker::new() else { return };
            let view = unsafe { &*webview.inner().cast::<NSView>() };
            let label = owner.label();
            BARS.with_borrow_mut(|bars| {
                if layout.items.is_empty() {
                    if bars.remove(label).is_some() {
                        view.setTouchBar(None);
                    }
                    return;
                }
                if let Some(bar) = bars.get_mut(label).filter(|bar| same_structure(&bar.layout, &layout)) {
                    for (index, item) in &bar.buttons {
                        if let TouchBarItem::Button(button) = &layout.items[*index] {
                            style(item, button);
                        }
                    }
                    bar.layout = layout;
                    return;
                }
                let bar = build(&owner, layout, mtm);
                view.setTouchBar(Some(&bar.touch_bar));
                bars.insert(label.to_owned(), bar);
                watch(label, view, mtm);
            });
        })
    }

    pub fn forget(label: &str) {
        BARS.with_borrow_mut(|bars| bars.remove(label));
        if let Some((view, watcher)) = WATCHERS.with_borrow_mut(|watchers| watchers.remove(label)) {
            let observer: &AnyObject = &watcher;
            unsafe {
                let _: () = msg_send![&*view, removeObserver: observer, forKeyPath: ns_string!("touchBar")];
            }
        }
    }

    fn style(item: &NSButtonTouchBarItem, button: &TouchBarButton) {
        item.setEnabled(button.enabled);
        item.setBezelColor(button.highlighted.then(NSColor::controlAccentColor).as_deref());
    }

    fn button(button: &TouchBarButton, receiver: &AnyObject, mtm: MainThreadMarker) -> Retained<NSButtonTouchBarItem> {
        let identifier = NSString::from_str(&button.id);
        let title = NSString::from_str(&button.title);
        let image = button.symbol.as_deref().and_then(|symbol| {
            NSImage::imageWithSystemSymbolName_accessibilityDescription(&NSString::from_str(symbol), Some(&title))
        });
        let target = Some(receiver);
        let action = Some(sel!(press:));
        let item = unsafe {
            match image {
                Some(image) if button.show_title => {
                    NSButtonTouchBarItem::buttonTouchBarItemWithIdentifier_title_image_target_action(
                        &identifier,
                        &title,
                        &image,
                        target,
                        action,
                        mtm,
                    )
                }
                Some(image) => NSButtonTouchBarItem::buttonTouchBarItemWithIdentifier_image_target_action(
                    &identifier,
                    &image,
                    target,
                    action,
                    mtm,
                ),
                None => NSButtonTouchBarItem::buttonTouchBarItemWithIdentifier_title_target_action(
                    &identifier,
                    &title,
                    target,
                    action,
                    mtm,
                ),
            }
        };
        style(&item, button);
        item.setCustomizationLabel(Some(&title));
        item
    }

    fn scrubber(scrubber: &TouchBarScrubber, source: &Source, mtm: MainThreadMarker) -> Retained<NSCustomTouchBarItem> {
        let view = NSScrubber::initWithFrame(NSScrubber::alloc(mtm), NSRect::ZERO);
        unsafe {
            view.registerClass_forItemIdentifier(
                Some(NSScrubberTextItemView::class()),
                &NSString::from_str(SCRUBBER_ITEM),
            )
        };
        let layout = NSScrubberFlowLayout::new(mtm);
        layout.setItemSpacing(5.0);
        view.setScrubberLayout(&layout);
        view.setMode(NSScrubberMode::Free);
        view.setShowsAdditionalContentIndicators(true);
        view.setSelectionBackgroundStyle(Some(&NSScrubberSelectionStyle::roundedBackgroundStyle(mtm)));
        view.setDataSource(Some(ProtocolObject::from_ref(source)));
        view.setDelegate(Some(ProtocolObject::from_ref(source)));
        let item = NSCustomTouchBarItem::initWithIdentifier(
            NSCustomTouchBarItem::alloc(mtm),
            &NSString::from_str(&scrubber.id),
        );
        item.setView(&view);
        item
    }

    fn space(size: TouchBarSpace) -> &'static NSString {
        unsafe {
            match size {
                TouchBarSpace::Small => NSTouchBarItemIdentifierFixedSpaceSmall,
                TouchBarSpace::Large => NSTouchBarItemIdentifierFixedSpaceLarge,
                TouchBarSpace::Flexible => NSTouchBarItemIdentifierFlexibleSpace,
            }
        }
    }

    fn build(window: &WebviewWindow, layout: TouchBarLayout, mtm: MainThreadMarker) -> Bar {
        let mut templates: Vec<Retained<NSTouchBarItem>> = Vec::new();
        let mut identifiers: Vec<Retained<NSString>> = Vec::new();
        let mut buttons = Vec::new();
        let mut targets = Vec::new();
        let mut sources = Vec::new();
        for (index, entry) in layout.items.iter().enumerate() {
            let item: Retained<NSTouchBarItem> = match entry {
                TouchBarItem::Space { size } => {
                    if !layout.centered {
                        identifiers.push(space(*size).retain());
                    }
                    continue;
                }
                TouchBarItem::Button(spec) => {
                    let target = Target::new(Press { window: window.clone(), id: spec.id.clone() }, mtm);
                    let item = button(spec, &target, mtm);
                    targets.push(target);
                    buttons.push((index, item.clone()));
                    Retained::into_super(item)
                }
                TouchBarItem::Scrubber(spec) => {
                    let titles = spec.items.iter().map(|title| NSString::from_str(title)).collect();
                    let source = Source::new(Entries { window: window.clone(), id: spec.id.clone(), titles }, mtm);
                    let item = scrubber(spec, &source, mtm);
                    sources.push(source);
                    Retained::into_super(item)
                }
            };
            identifiers.push(item.identifier());
            templates.push(item);
        }
        let touch_bar = NSTouchBar::new(mtm);
        if layout.centered {
            let group = NSGroupTouchBarItem::groupItemWithIdentifier_items(
                ns_string!(GROUP),
                &NSArray::from_retained_slice(&templates),
                mtm,
            );
            touch_bar.setTemplateItems(&NSSet::from_slice(&[&**group]));
            touch_bar.setDefaultItemIdentifiers(&NSArray::from_slice(&[ns_string!(GROUP)]));
            touch_bar.setPrincipalItemIdentifier(Some(ns_string!(GROUP)));
        } else {
            let items: Vec<&NSTouchBarItem> = templates.iter().map(|item| &**item).collect();
            touch_bar.setTemplateItems(&NSSet::from_slice(&items));
            touch_bar.setDefaultItemIdentifiers(&NSArray::from_retained_slice(&identifiers));
        }
        Bar { layout, touch_bar, buttons, _targets: targets, _sources: sources }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn button(id: &str, enabled: bool) -> TouchBarItem {
        TouchBarItem::Button(TouchBarButton {
            id: id.into(),
            title: id.into(),
            symbol: Some("arrow.turn.down.right".into()),
            show_title: false,
            enabled,
            highlighted: false,
        })
    }

    fn layout(items: Vec<TouchBarItem>) -> TouchBarLayout {
        TouchBarLayout { items, centered: false }
    }

    #[test]
    fn enablement_alone_keeps_the_structure() {
        assert!(same_structure(
            &layout(vec![button("debug.stepOver", true)]),
            &layout(vec![button("debug.stepOver", false)])
        ));
    }

    #[test]
    fn other_items_change_the_structure() {
        let step = layout(vec![button("debug.stepOver", true)]);
        assert!(!same_structure(&step, &layout(vec![button("debug.stepInto", true)])));
        assert!(!same_structure(&step, &layout(vec![])));
        assert!(!same_structure(&step, &TouchBarLayout { centered: true, ..step.clone() }));
        let list = |items: &[&str]| {
            layout(vec![TouchBarItem::Scrubber(TouchBarScrubber {
                id: "popup".into(),
                items: items.iter().map(|s| s.to_string()).collect(),
            })])
        };
        assert!(!same_structure(&list(&["a"]), &list(&["b"])));
    }

    #[test]
    fn reads_the_layout_the_frontend_sends() {
        let json = r#"{"centered":false,"items":[
            {"kind":"button","id":"run.run","title":"Run","symbol":"play.fill","showTitle":false,"enabled":true,"highlighted":false},
            {"kind":"space","size":"flexible"},
            {"kind":"scrubber","id":"popup","items":["One","Two"]}]}"#;
        let parsed: TouchBarLayout = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.items.len(), 3);
        assert_eq!(parsed.items[1], TouchBarItem::Space { size: TouchBarSpace::Flexible });
    }
}
