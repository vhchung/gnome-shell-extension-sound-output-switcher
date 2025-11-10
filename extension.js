import GObject from 'gi://GObject';
import St from 'gi://St';
import Gvc from 'gi://Gvc';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const SoundOutputSwitcherIndicator = GObject.registerClass(
class SoundOutputSwitcherIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.5, 'Sound Output Switcher');
        this._controlSignals = [];
        this._deviceIds = new Set();

        this._control = new Gvc.MixerControl({
            name: 'Sound Output Switcher',
        });
        this._control.open();

        // Thêm icon vào panel
        this.add_child(new St.Icon({
            icon_name: 'audio-speakers-symbolic',
            style_class: 'system-status-icon',
        }));

        // Lắng nghe các sự kiện thay đổi thiết bị để tự động cập nhật menu
        this._connectControlSignals();

        // Bắt đầu xây dựng menu
        this._buildMenu();
    }

    _connectControlSignals() {
        const addSignal = (signal, handler) => {
            this._controlSignals.push(this._control.connect(signal, handler));
        };

        addSignal('state-changed', () => {
            if (this._control.get_state() === Gvc.MixerControlState.READY)
                this._populateDeviceIds();
            this._buildMenu();
        });
        addSignal('default-sink-changed', () => this._buildMenu());
        addSignal('output-added', (_control, id) => {
            if (typeof id === 'number')
                this._deviceIds.add(id);
            this._buildMenu();
        });
        addSignal('output-removed', (_control, id) => {
            if (typeof id === 'number')
                this._deviceIds.delete(id);
            this._buildMenu();
        });
        addSignal('active-output-update', () => this._buildMenu());
    }

    _buildMenu() {
        this.menu.removeAll();

        const state = this._control.get_state();
        if (state !== Gvc.MixerControlState.READY) {
            this.menu.addMenuItem(new PopupMenu.PopupMenuItem('Loading output devices…'));
            return;
        }

        this._populateDeviceIds();

        if (this._deviceIds.size === 0) {
            this.menu.addMenuItem(new PopupMenu.PopupMenuItem('No output devices found'));
            return;
        }

        const activeStream = this._control.get_default_sink();
        const activeDevice = activeStream ? this._control.lookup_device_from_stream(activeStream) : null;
        const activeId = activeDevice ? activeDevice.get_id() : null;

        const sortedDevices = Array.from(this._deviceIds)
            .map(id => this._control.lookup_output_id(id))
            .filter(device => device)
            .sort((a, b) => {
                const labelA = this._deviceLabel(a).toLowerCase();
                const labelB = this._deviceLabel(b).toLowerCase();
                return labelA.localeCompare(labelB);
            });

        if (sortedDevices.length === 0) {
            this.menu.addMenuItem(new PopupMenu.PopupMenuItem('No output devices found'));
            return;
        }

        for (const device of sortedDevices) {
            const label = this._deviceLabel(device);
            const icon = typeof device.get_gicon === 'function' ? device.get_gicon() : null;
            const menuItem = icon
                ? new PopupMenu.PopupImageMenuItem(label, icon)
                : new PopupMenu.PopupMenuItem(label);

            if (device.get_id() === activeId)
                menuItem.setOrnament(PopupMenu.Ornament.CHECK);

            const deviceId = device.get_id();
            menuItem.connect('activate', () => {
                if (this._control.get_state() !== Gvc.MixerControlState.READY)
                    return;

                const target = this._control.lookup_output_id(deviceId);
                if (target)
                    this._control.change_output(target);
            });

            this.menu.addMenuItem(menuItem);
        }
    }

    _populateDeviceIds() {
        if (this._deviceIds.size > 0)
            return;

        let misses = 0;
        for (let id = 1; id <= 512 && misses < 32; id++) {
            const device = this._control.lookup_output_id(id);
            if (device) {
                this._deviceIds.add(id);
                misses = 0;
            } else {
                misses++;
            }
        }
    }

    _deviceLabel(device) {
        let description = device.description;
        if (!description && typeof device.get_description === 'function')
            description = device.get_description();
        if (!description)
            description = 'Unknown device';

        let origin = device.origin;
        if (!origin && typeof device.get_origin === 'function')
            origin = device.get_origin();

        if (origin && origin.length > 0)
            return `${description} – ${origin}`;
        return description;
    }

    _onDestroy() {
        // Ngắt kết nối các tín hiệu khi extension bị tắt
        for (const signal of this._controlSignals)
            this._control.disconnect(signal);
        this._deviceIds.clear();
        this._control = null;
        super._onDestroy();
    }
});

export default class SoundOutputSwitcherExtension extends Extension {
    constructor(metadata) {
        super(metadata);
        this._indicator = null;
    }

    enable() {
        this._indicator = new SoundOutputSwitcherIndicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator.destroy();
        this._indicator = null;
    }
}
