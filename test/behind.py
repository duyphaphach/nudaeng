"""A plain green window over the whole screen, for test/desktop.mjs. He is easy to find on it. It writes every click and every typed letter to the file in the first argument."""
import sys
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('Gdk', '3.0')
from gi.repository import Gdk, Gtk

def log(what):
    with open(sys.argv[1], 'a') as out: out.write(what + '\n')

style = Gtk.CssProvider(); style.load_from_data(b'window { background: #00ff00; }')
Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
window = Gtk.Window(title='behind'); window.set_decorated(False); window.maximize(); window.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
window.connect('button-press-event', lambda _, e: log('click') if e.type == Gdk.EventType.BUTTON_PRESS else None); window.connect('key-press-event', lambda _, e: log(f'key {Gdk.keyval_name(e.keyval)}')); window.connect('destroy', Gtk.main_quit)
window.show_all(); Gtk.main()
