import type { Setting, SettingDefinitionItem, SettingDefinitionPage, SettingDefinitionRender, SettingGroupItem } from "obsidian";
import { labelSetting } from "./ui";

/**
 * Declarative entries supply searchable names, descriptions and native sub-pages.
 * Custom controls still use Authority's serialized saveSettings() path, including
 * nested fields and module side effects; host auto-binding would bypass it.
 */
export class SettingsForm {
  readonly items: SettingDefinitionItem[] = [];
  private rows?: SettingGroupItem[];

  group(heading?: string): SettingsForm {
    this.startGroup(heading);
    return this;
  }

  private startGroup(heading?: string): SettingGroupItem[] {
    const items: SettingGroupItem[] = [];
    this.items.push({ type: "group", heading, cls: "authority-settings", items });
    this.rows = items;
    return items;
  }

  private groupItems(): SettingGroupItem[] {
    return this.rows ?? this.startGroup();
  }

  row(name = "", desc?: string): SettingsRow {
    const row = new SettingsRow(name, desc);
    this.groupItems().push(row.definition);
    return row;
  }

  page(definition: SettingDefinitionPage): this {
    this.groupItems().push(definition);
    return this;
  }
}

class SettingsRow {
  private readonly controls: ((setting: Setting) => void)[] = [];
  readonly definition: SettingDefinitionRender;

  constructor(name: string, desc?: string) {
    this.definition = {
      name,
      desc,
      render: (setting) => {
        for (const render of this.controls) render(setting);
        labelSetting(setting.settingEl);
      },
    };
  }

  setName(name: string): this {
    this.definition.name = name;
    return this;
  }

  setDesc(desc: string): this {
    this.definition.desc = desc;
    return this;
  }

  use(render: (setting: Setting) => void): this {
    this.controls.push(render);
    return this;
  }

  addToggle(fn: Parameters<Setting["addToggle"]>[0]): this {
    return this.use((setting) => setting.addToggle(fn));
  }

  addText(fn: Parameters<Setting["addText"]>[0]): this {
    return this.use((setting) => setting.addText(fn));
  }

  addTextArea(fn: Parameters<Setting["addTextArea"]>[0]): this {
    return this.use((setting) => setting.addTextArea(fn));
  }

  addSlider(fn: Parameters<Setting["addSlider"]>[0]): this {
    return this.use((setting) => setting.addSlider(fn));
  }

  addDropdown(fn: Parameters<Setting["addDropdown"]>[0]): this {
    return this.use((setting) => setting.addDropdown(fn));
  }

  addColorPicker(fn: Parameters<Setting["addColorPicker"]>[0]): this {
    return this.use((setting) => setting.addColorPicker(fn));
  }

  addExtraButton(fn: Parameters<Setting["addExtraButton"]>[0]): this {
    return this.use((setting) => setting.addExtraButton(fn));
  }

  addButton(fn: Parameters<Setting["addButton"]>[0]): this {
    return this.use((setting) => setting.addButton(fn));
  }
}
