package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.*;
import com.github.yyyyolo7a79.woodfish.ui.WoodfishPresets.Preset;
import com.intellij.icons.AllIcons;
import com.intellij.openapi.options.ShowSettingsUtil;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.*;
import com.intellij.openapi.ui.popup.*;
import com.intellij.openapi.ui.popup.util.BaseListPopupStep;
import com.intellij.util.ui.*;
import org.jetbrains.annotations.*;

import javax.swing.Icon;
import java.awt.Component;
import java.util.*;

/** Preset chooser popup and save/overwrite dialogs shared by actions and settings UI. */
public final class PresetUi {
    private PresetUi() {}

    public static void showChooser(@Nullable Project project) {
        WoodfishState current = WoodfishSettings.getInstance().snapshotState();
        List<Entry> entries = new ArrayList<>();
        for (Preset p : WoodfishPresets.all(current)) entries.add(new Entry(p, null));
        entries.add(new Entry(null, Command.SAVE));
        entries.add(new Entry(null, Command.MANAGE));
        WoodfishMenus.showCentered(
                JBPopupFactory.getInstance().createListPopup(new PresetStep(project, entries, WoodfishPresets.matching(current))),
                project);
    }

    public static void apply(@Nullable Project project, @NotNull Preset preset) {
        WoodfishSettings.getInstance().update(preset::applyTo);
        WoodfishNotifier.warnIfOverlayOff(project, WoodfishBundle.text("preset.applied", WoodfishPresets.displayName(preset)));
    }

    public static void saveCurrent(@Nullable Project project) {
        String name = askName(project, null, WoodfishSettings.getInstance().snapshotState());
        if (name == null) return;
        WoodfishSettings.getInstance().update(s -> WoodfishPresets.saveCurrent(s, name));
        WoodfishNotifier.info(project, WoodfishBundle.text("preset.saved"),
                WoodfishBundle.text("preset.saved.detail", WoodfishNotifier.escape(name)));
    }

    public static @Nullable String askName(@Nullable Project project, @Nullable Component parent,
                                           @NotNull WoodfishState target) {
        InputValidatorEx validator = text -> WoodfishPresets.validateName(text, target);
        String msg = WoodfishBundle.text("preset.name.prompt"), title = WoodfishBundle.text("preset.name.title");
        String initial = WoodfishPresets.suggestName(target);
        String raw = parent != null
                ? Messages.showInputDialog(parent, msg, title, null, initial, validator)
                : Messages.showInputDialog(project, msg, title, null, initial, validator);
        if (raw == null) return null;
        String name = raw.strip();
        if (WoodfishPresets.findCustom(target, name) != null) {
            var confirm = MessageDialogBuilder
                    .yesNo(WoodfishBundle.text("preset.replace.title"), WoodfishBundle.text("preset.replace.detail", name))
                    .yesText(WoodfishBundle.text("preset.replace")).noText(WoodfishBundle.text("cancel"));
            if (!(parent != null ? confirm.ask(parent) : confirm.ask(project))) return null;
        }
        return name;
    }

    private enum Command {
        SAVE(WoodfishBundle.text("preset.save")),
        MANAGE(WoodfishBundle.text("preset.manage"));
        final String text;
        Command(String text) { this.text = text; }
    }

    private record Entry(@Nullable Preset preset, @Nullable Command command) {}

    private static final class PresetStep extends BaseListPopupStep<Entry> implements ListPopupStepEx<Entry> {
        private final @Nullable Project project;
        private final @Nullable Preset matched;

        PresetStep(@Nullable Project project, List<Entry> entries, @Nullable Preset matched) {
            super(WoodfishBundle.text("preset.chooser"), entries);
            this.project = project;
            this.matched = matched;
            for (int i = 0; i < entries.size(); i++) if (isMatched(entries.get(i))) setDefaultOptionIndex(i);
        }

        private boolean isMatched(Entry e) {
            return e.preset() != null && matched != null
                    && e.preset().builtIn() == matched.builtIn() && e.preset().name().equals(matched.name());
        }

        @Override public @NotNull String getTextFor(Entry v) {
            return v.preset() != null ? WoodfishPresets.displayName(v.preset()) : v.command().text;
        }

        @Override public @Nullable String getSecondaryTextFor(Entry v) {
            Preset p = v.preset();
            if (p == null) return v.command() == Command.MANAGE ? WoodfishBundle.text("preset.manage.hint") : null;
            return p.builtIn() ? WoodfishPresets.displayDescription(p) : WoodfishPresets.summary(p.values());
        }

        @Override public @Nullable String getTooltipTextFor(Entry v) { return isMatched(v) ? WoodfishBundle.text("preset.matches") : null; }
        @Override public void setEmptyText(@NotNull StatusText emptyText) {}

        @Override public Icon getIconFor(Entry v) {
            if (v.command() == Command.SAVE) return AllIcons.Actions.MenuSaveall;
            if (v.command() == Command.MANAGE) return AllIcons.General.Settings;
            return isMatched(v) ? AllIcons.Actions.Checked : EmptyIcon.ICON_16;
        }

        @Override public @Nullable ListSeparator getSeparatorAbove(Entry v) {
            List<Entry> values = getValues();
            int idx = values.indexOf(v);
            Entry prev = idx > 0 ? values.get(idx - 1) : null;
            Preset p = v.preset();
            if (p != null && p.builtIn() && prev == null) return new ListSeparator(WoodfishBundle.text("preset.group.builtin"));
            if (p != null && !p.builtIn() && (prev == null || prev.preset() == null || prev.preset().builtIn())) {
                return new ListSeparator(WoodfishBundle.text("preset.group.custom"));
            }
            return v.command() == Command.SAVE ? new ListSeparator() : null;
        }

        @Override public @Nullable PopupStep<?> onChosen(Entry sel, boolean finalChoice) {
            return doFinalStep(() -> {
                if (sel.preset() != null) apply(project, sel.preset());
                else if (sel.command() == Command.SAVE) saveCurrent(project);
                else ShowSettingsUtil.getInstance().showSettingsDialog(project, WoodfishConfigurable.class);
            });
        }
    }
}
