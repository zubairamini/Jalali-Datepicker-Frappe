const TYPE_DATE = 'date';
const TYPE_DATETIME = 'datetime';
const ISM_DATE_FORMAT = frappe.boot['islamic_date_datepicker_format'] || 'mm-dd-yyyy';

const frappeDateFormatter = frappe.form.formatters.Date;
const frappeDatetimeFormatter = frappe.form.formatters.Datetime;

function getISMCalendar() {
        return $.calendars.instance('iranian', 'en_US');
    }

function ad2ism(m, type, dateFormat = ISM_DATE_FORMAT) {
    if (!m) { return null; }
    if(m.year() > 2076){
        return false;
    }
    return ad2ism_date(m, type).formatDate(dateFormat);
}

function ad2ism_date(m, type = TYPE_DATE) {
    let adDate;

    if (type == TYPE_DATETIME) {
        adDate = moment(m.clone().toDate(), 'YYYY-MM-DD HH:mm:ss').utc().toDate();
    } else {
        adDate = m.toDate();
    }

    return getISMCalendar().fromJSDate(adDate);
}

function getParsedMoment(value) {
    const parsedFromFrappe = moment(frappe.datetime.str_to_obj(value));
    if (parsedFromFrappe.isValid()) {
        return parsedFromFrappe;
    }
    return moment(value);
}
// Display only. Keep Frappe's input values and picker formats for editing and parsing.
function dateParts(value, type) {
    if (!value || (typeof value === 'string' && !value.trim())) return;
    const timed = type === TYPE_DATETIME;
    const local = timed ? moment(frappe.datetime.convert_to_user_tz(value)) : getParsedMoment(value);
    if (!local.isValid()) return;
    const shamsi = ad2ism(local, type, 'yyyy/mm/dd');
    if (!shamsi) return;
    const time = timed ? ' ' + local.format(frappe.boot.sysdefaults.time_format || 'HH:mm:ss') : '';
    return [shamsi + time, local.format('DD MMM YYYY')];
}

function displayPair(parts, plain = false) {
    const [primary, secondary] = parts;
    const title = primary + ' · ' + secondary;
    if (plain) return title;
    const escape = frappe.utils.escape_html;
    return '<span class="shamsi-pair" dir="ltr" title="' + escape(title) + '">' +
        '<span>' + escape(primary) + '</span>' +
        '<span class="shamsi-secondary"> · ' + escape(secondary) + '</span></span>';
}

function dualFormatter(original, type) {
    return function(value, df, options) {
        const formatted = original.apply(this, arguments);
        if (!formatted) return formatted;
        const parts = dateParts(value, type);
        return parts ? displayPair(parts, options?.only_value) : formatted;
    };
}

const FormatFormDate = dualFormatter(frappeDateFormatter, TYPE_DATE);
const FormatFormDatetime = dualFormatter(frappeDatetimeFormatter, TYPE_DATETIME);
frappe.form.formatters.Date = FormatFormDate;
frappe.form.formatters.Datetime = FormatFormDatetime;

// Inspect asset loading and later overrides without logging document values.
frappe.shamsiInlineStatus = () => ({
    version: 'inline-3',
    css: getComputedStyle(document.documentElement).getPropertyValue('--shamsi-inline-version').trim(),
    dateFormatter: frappe.form.formatters.Date === FormatFormDate,
    datetimeFormatter: frappe.form.formatters.Datetime === FormatFormDatetime,
    dateControl: frappe.ui.form.ControlDate.prototype._printDateConversion === inlineDatePaint,
    datetimeControl: frappe.ui.form.ControlDatetime.prototype._printDateConversion === inlineDatetimePaint,
});

function rangeParts(values) {
    if (!Array.isArray(values) || values.length !== 2) return;
    const start = dateParts(values[0], TYPE_DATE);
    const end = dateParts(values[1], TYPE_DATE);
    if (start && end) return start.map((v, i) => v + ' – ' + end[i]);
}

// The overlay never becomes the field value. Reveal the original editor on focus.
function paintInput($input, parts) {
    if (!$input?.length) return;
    const $host = $input.parent();
    let $layer = $host.children('.shamsi-overlay');
    // Preserve any title supplied by the surrounding filter or page.
    if ($input.attr('title') === $input.data('shamsiTitle') && $input.data('shamsiTitle')) {
        $input.removeAttr('title').removeData('shamsiTitle');
    }
    if (!parts) {
        $layer.remove();
        $input.removeClass('shamsi-covered');
        return;
    }
    if (!$layer.length) {
        $host.addClass('shamsi-host');
        $layer = $('<span class="shamsi-overlay" hidden aria-hidden="true"></span>').appendTo($host);
    }
    $input.addClass('shamsi-covered');
    const title = parts.join(' · ');
    if (!$input.attr('title')) $input.attr('title', title).data('shamsiTitle', title);
    $layer.html(displayPair(parts));
}

function paintDate(control, value) {
    const type = control.df.fieldtype === 'Datetime' ? TYPE_DATETIME : TYPE_DATE;
    const parts = dateParts(value, type);
    const $active = control.datepicker_ism ? control.$ismInput : control.$input;
    control.$wrapper.find('input.shamsi-covered').removeClass('shamsi-covered');
    paintInput($active, control.can_write() ? parts : null);
}

if (frappe.ui.form.ControlDateRange) {
    const originalRange = frappe.form.formatters.DateRange;
    frappe.form.formatters.DateRange = function(value, df, options) {
        const parts = rangeParts(value);
        return parts ? displayPair(parts, options?.only_value) : originalRange.apply(this, arguments);
    };
    frappe.ui.form.ControlDateRange = class extends frappe.ui.form.ControlDateRange {
        set_input(...args) {
            const result = super.set_input(...args);
            paintInput(this.$input, rangeParts(this.value));
            return result;
        }
    };
}

// Mobile filter sheets format Between directly instead of using DateRange.
const filterGroup = frappe.ui.FilterGroup?.prototype;
if (filterGroup?.get_sheet_value) {
    const original = filterGroup.get_sheet_value;
    filterGroup.get_sheet_value = function(filter) {
        if (filter.field?.df?.fieldtype === 'DateRange' && filter.get_condition() === 'Between') {
            const parts = rangeParts(filter.get_selected_value());
            if (parts) return displayPair(parts, true);
        }
        return original.apply(this, arguments);
    };
}

frappe.ui.form.ControlDate = class CustomControlDate extends frappe.ui.form.ControlDate {
    make_input() {
        this.datepicker_ism = true;
        super.make_input();
        this.$ismInput = this.$input.clone();
        this.$ismInput.addClass('hide');
        this.islamic_make_picker();
        this._toggleDatepicker();
    }
    make_wrapper() {
        if (this.only_input) {
            this.$wrapper = $('<div class="form-group frappe-control islamic_datepicker_multi"><span class="isd_switch_btn" title="Switch Calendar"></span>').appendTo(this.parent);
        } else {
            this.$wrapper = $(
                `<div class="frappe-control nd_datepickers_container">
                <div class="form-group">
                    <div class="clearfix">
                        <label class="control-label" style="padding-right: 0px;"></label>
                        <span class="help"></span>
                    </div>
                    <div class="control-input-wrapper islamic_datepicker_multi">
                        <div class="control-input"></div>
                        <span class="isd_switch_btn" title="Switch Calendar"></span>
                        <div class="control-value like-disabled-input" style="display: none;"></div>
                        <p class="help-box small text-muted"></p>
                    </div>
                </div>
            </div>`
            ).appendTo(this.parent);
        }
        this.bind_events();
    }
    bind_events() {
        this.$wrapper.on('click', '.isd_switch_btn', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                this.datepicker_ism = !this.datepicker_ism;
                this._toggleDatepicker();
        });
    }
    _toggleDatepicker(){
        if (!this.$ismInput || !this.$ismInput.length) { return; }

        const $controlValue = this.$wrapper.find('.control-value');
        if (!this.can_write()) {
            this._setReadOnlyDisplayValue($controlValue);
            this.$input.addClass('hide');
            this.$ismInput.addClass('hide');
            this.$wrapper.find('.isd_switch_btn').show();
            this._printDateConversion();
            return;
        }

        $controlValue.hide();
        this.$wrapper.find('.isd_switch_btn').show();

        if (this.datepicker_ism === true) {
            this.$ismInput.removeClass('hide');
            this.$input.addClass('hide');
        } else {
            this.$input.removeClass('hide');
            this.$ismInput.addClass('hide');
        }
        this._printDateConversion();
    }
    _setReadOnlyDisplayValue($controlValue = this.$wrapper.find('.control-value')) {
        $controlValue.html(this._getReadOnlyDisplayValue()).show();
    }
    _getReadOnlyDisplayValue() {
        const value = this.get_value();
        if (!value) {
            return '&nbsp;';
        }
        const parts = dateParts(value, this.df.fieldtype === 'Datetime' ? TYPE_DATETIME : TYPE_DATE);
        return parts ? displayPair(parts) : frappe.utils.escape_html(this.format_for_input(value) || '');
    }
    islamic_make_picker(){
        $(this.$ismInput).removeAttr('readonly');
        this.$input.after(this.$ismInput);
        this.$ismInput.calendarsPicker('destroy');
        this.$ismInput.calendarsPicker({
            calendar: getISMCalendar(),
            dateFormat: ISM_DATE_FORMAT,
            prevText: 'Prev',
            nextText: 'Next',
            todayText: 'Today',
            clearText: 'Clear',
            closeText: 'Close',
            onShow: function(picker) {
                $(picker).find('.calendars-cmd-today').on('click', function() {
                    const calendar = $.calendars.instance('islamic', 'en_US');
                    const today = calendar.newDate();
                    this.$ismInput.calendarsPicker('setDate', today);
                }.bind(this));
            }.bind(this),
            onSelect: this.onISMDateSelect.bind(this),
            onClose: this.onISMDatepickerClose.bind(this)
        });
    }
    onISMDateSelect([cdate]){
        let currentValue = this.get_value();
        let timeInfo;
        if (currentValue) {
            const dateTime = moment(frappe.datetime.str_to_obj(currentValue));
            timeInfo = {
                hours: dateTime.hours(),
                minutes: dateTime.minutes(),
                seconds: dateTime.seconds(),
            };
        }
        let selected_date = cdate && moment(cdate.toJSDate()) || undefined;

        if (selected_date && timeInfo) {
            selected_date.set(timeInfo);
        }

        if (selected_date && moment(this.get_value(), this.date_format).isSame(selected_date)) {
            return;
        }
        this.set_value(selected_date.format(this.date_format));
    }
    onISMDatepickerClose([cdate]){
        this.onISMDateSelect([cdate]);
        this.$ismInput.blur();
    }
    _printDateConversion() {
        paintDate(this, this.get_value());
    }
    set_formatted_input(value) {
        const spset = super.set_formatted_input(value);
        if (value) {
            let m = moment(frappe.datetime.str_to_obj(value));
            this.$ismInput.val(ad2ism(m) || '');
        } else {
            this.$ismInput.val('');
        }
        if (!this.can_write()) {
            this._setReadOnlyDisplayValue();
        }
        paintDate(this, value);
        return spset;
    }
    refresh() {
        super.refresh();
        if (!this.can_write()) {
            this._setReadOnlyDisplayValue();
        }
        this._printDateConversion();
        this.$wrapper.find('.isd_switch_btn').css('display', 'block');
    }
}

frappe.ui.form.ControlDatetime = class CustomControlDateDate extends frappe.ui.form.ControlDatetime {
        make_input() {
        this.datepicker_ism = true;
        super.make_input();
        this.$ismInput = this.$input.clone();
        this.$ismInput.addClass('hide');
        this.islamic_make_picker();
        this._toggleDatepicker();
    }
    make_wrapper() {
        if (this.only_input) {
            this.$wrapper = $('<div class="form-group frappe-control islamic_datepicker_multi"><span class="isd_switch_btn" title="Switch Calendar"></span>').appendTo(this.parent);
        } else {
            this.$wrapper = $(
                `<div class="frappe-control nd_datepickers_container">
                <div class="form-group">
                    <div class="clearfix">
                        <label class="control-label" style="padding-right: 0px;"></label>
                        <span class="help"></span>
                    </div>
                    <div class="control-input-wrapper islamic_datepicker_multi">
                        <div class="control-input"></div>
                        <span class="isd_switch_btn" title="Switch Calendar"></span>
                        <div class="control-value like-disabled-input" style="display: none;"></div>
                        <p class="help-box small text-muted"></p>
                    </div>
                </div>
            </div>`
            ).appendTo(this.parent);
        }
        this.bind_events();
    }
    bind_events() {
        this.$wrapper.on('click', '.isd_switch_btn', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                this.datepicker_ism = !this.datepicker_ism;
                this._toggleDatepicker();
        });
    }
    _toggleDatepicker(){
        if (!this.$ismInput || !this.$ismInput.length) { return; }

        const $controlValue = this.$wrapper.find('.control-value');
        if (!this.can_write()) {
            this._setReadOnlyDisplayValue($controlValue);
            this.$input.addClass('hide');
            this.$ismInput.addClass('hide');
            this.$wrapper.find('.isd_switch_btn').show();
            this._printDateConversion();
            return;
        }

        $controlValue.hide();
        this.$wrapper.find('.isd_switch_btn').show();

        if (this.datepicker_ism === true) {
            this.$ismInput.removeClass('hide');
            this.$input.addClass('hide');
        } else {
            this.$input.removeClass('hide');
            this.$ismInput.addClass('hide');
        }
        this._printDateConversion();
    }
    _setReadOnlyDisplayValue($controlValue = this.$wrapper.find('.control-value')) {
        $controlValue.html(this._getReadOnlyDisplayValue()).show();
    }
    _getReadOnlyDisplayValue() {
        const value = this.get_value();
        if (!value) {
            return '&nbsp;';
        }
        const parts = dateParts(value, this.df.fieldtype === 'Datetime' ? TYPE_DATETIME : TYPE_DATE);
        return parts ? displayPair(parts) : frappe.utils.escape_html(this.format_for_input(value) || '');
    }
    islamic_make_picker(){
        $(this.$ismInput).removeAttr('readonly');
        this.$input.after(this.$ismInput);
        this.$ismInput.calendarsPicker('destroy');
        this.$ismInput.calendarsPicker({
            calendar: getISMCalendar(),
            dateFormat: ISM_DATE_FORMAT,
            prevText: 'Prev',
            nextText: 'Next',
            todayText: 'Today',
            i: 'Clear',
            closeText: 'Close',
            onShow: function(picker) {
                $(picker).find('.calendars-cmd-today').on('click', function() {
                    const calendar = $.calendars.instance('islamic', 'en_US');
                    const today = calendar.newDate();
                    this.$ismInput.calendarsPicker('setDate', today);
                }.bind(this));
            }.bind(this),
            onSelect: this.onISMDateSelect.bind(this),
            onClose: this.onISMDatepickerClose.bind(this)
        });
    }
    onISMDateSelect([cdate]){
        let currentValue = this.get_value();
        let timeInfo;
        if (currentValue) {
            const dateTime = moment(frappe.datetime.str_to_obj(currentValue));
            timeInfo = {
                hours: dateTime.hours(),
                minutes: dateTime.minutes(),
                seconds: dateTime.seconds(),
            };
        }
        let selected_date = cdate && moment(cdate.toJSDate()) || undefined;

        if (selected_date && timeInfo) {
            selected_date.set(timeInfo);
        }

        if (selected_date && moment(this.get_value(), this.date_format).isSame(selected_date)) {
            return;
        }
        this.set_value(selected_date.format(this.date_format));
    }
    onISMDatepickerClose([cdate]){
        this.onISMDateSelect([cdate]);
        this.$ismInput.blur();
    }
    _printDateConversion() {
        paintDate(this, this.get_value());
    }
    set_formatted_input(value) {
        const spset = super.set_formatted_input(value);
        if (value) {
            let m = moment(frappe.datetime.str_to_obj(value));
            this.$ismInput.val(ad2ism(m) || '');
        } else {
            this.$ismInput.val('');
        }
        if (!this.can_write()) {
            this._setReadOnlyDisplayValue();
        }
        paintDate(this, value);
        return spset;
    }
    refresh() {
        super.refresh();
        if (!this.can_write()) {
            this._setReadOnlyDisplayValue();
        }
        this._printDateConversion();
        this.$wrapper.find('.isd_switch_btn').css('display', 'block');
    }
}


const inlineDatePaint = frappe.ui.form.ControlDate.prototype._printDateConversion;
const inlineDatetimePaint = frappe.ui.form.ControlDatetime.prototype._printDateConversion;

class CustomDataTable extends DataTable {
    initializeComponents() {
        super.initializeComponents();
        const originalsetColumnHeaderWidth = this.columnmanager.setColumnHeaderWidth;
        const originalsetColumnWidth = this.columnmanager.setColumnWidth;
        this.columnmanager.setColumnHeaderWidth = function(colIndex) {
            originalsetColumnHeaderWidth.call(this, colIndex);
            var column = this.getColumn(colIndex);
            if(['Datetime', 'Date'].includes(column.fieldtype)){
                let $column = this.$columnMap[colIndex];
                $column.style.width = '300' + 'px';
            }
        };
        this.columnmanager.setColumnWidth = function(colIndex, width) {
            var column = this.getColumn(colIndex);
            if(['Datetime', 'Date'].includes(column.fieldtype)){
                width = '300';
            }
            originalsetColumnWidth.call(this, colIndex, width);
            
        };
        const originalgetCellContent = this.cellmanager.getCellContent;
        this.cellmanager.getCellContent = function(cell, refreshHtml = false) {
            var hcontent = originalgetCellContent.call(this, cell, refreshHtml);
            if(!cell.isHeader && !cell.isFilter && cell.column && cell.column.fieldtype != undefined && ['Date', 'Datetime'].includes(cell.column.fieldtype) && cell.content != undefined){
                if(cell.column.fieldtype == 'Date'){
                    cell.html = FormatFormDate(cell.content);
                }
                if(cell.column.fieldtype == 'Datetime'){
                    cell.html = FormatFormDatetime(cell.content);
                }
                hcontent = originalgetCellContent.call(this, cell, refreshHtml); 
            }
            return hcontent;
            
        };
    }
}
window.DataTable = CustomDataTable;
frappe.provide("frappe.views");
frappe.views.QueryReport = class CustomQueryReport extends frappe.views.QueryReport {
    init() {
        var def = super.init();
        return def;
    }
    render_datatable() {
            super.render_datatable();

            if (this.datatable) {
                let columns = this.columns.filter((col) => !col.hidden);
                $(this.datatable.wrapper).empty();
                this.datatable.buildOptions({
                    cellHeight: 47,
                });
                this.datatable.prepare();
                this.datatable.initializeComponents();
                this.datatable.refresh(this.data, columns);
                // this.datatable.columnmanager.applyDefaultSortOrder();
            }
    }
}
frappe.views.ReportView = class CustomReportView extends frappe.views.ReportView {
    setup_datatable(values) {
        this.$datatable_wrapper.empty();
        this.datatable = new window.DataTable(this.$datatable_wrapper[0], {
            columns: this.columns,
            data: this.get_data(values),
            getEditor: this.get_editing_object.bind(this),
            language: frappe.boot.lang,
            translations: frappe.utils.datatable.get_translations(),
            checkboxColumn: true,
            inlineFilters: true,
            cellHeight: 50,
            direction: frappe.utils.is_rtl() ? "rtl" : "ltr",
            events: {
                onRemoveColumn: (column) => {
                    this.remove_column_from_datatable(column);
                },
                onSwitchColumn: (column1, column2) => {
                    this.switch_column(column1, column2);
                },
                onCheckRow: () => {
                    const checked_items = this.get_checked_items();
                    this.toggle_actions_menu_button(checked_items.length > 0);
                },
            },
            hooks: {
                columnTotal: frappe.utils.report_column_total,
            },
            headerDropdown: [
                {
                    label: __("Add Column"),
                    action: (datatabe_col) => {
                        let columns_in_picker = [];
                        const columns = this.get_columns_for_picker();

                        columns_in_picker = columns[this.doctype]
                            .filter((df) => !this.is_column_added(df))
                            .map((df) => ({
                                label: __(df.label, null, df.parent),
                                value: df.fieldname,
                            }));

                        delete columns[this.doctype];

                        for (let cdt in columns) {
                            columns[cdt]
                                .filter((df) => !this.is_column_added(df))
                                .map((df) => ({
                                    label: __(df.label, null, df.parent) + ` (${cdt})`,
                                    value: df.fieldname + "," + cdt,
                                }))
                                .forEach((df) => columns_in_picker.push(df));
                        }

                        const d = new frappe.ui.Dialog({
                            title: __("Add Column"),
                            fields: [
                                {
                                    label: __("Select Column"),
                                    fieldname: "column",
                                    fieldtype: "Autocomplete",
                                    options: columns_in_picker,
                                },
                                {
                                    label: __("Insert Column Before {0}", [
                                        __(datatabe_col.docfield.label).bold(),
                                    ]),
                                    fieldname: "insert_before",
                                    fieldtype: "Check",
                                },
                            ],
                            primary_action: ({ column, insert_before }) => {
                                if (!columns_in_picker.map((col) => col.value).includes(column)) {
                                    frappe.show_alert({
                                        message: __("Invalid column"),
                                        indicator: "orange",
                                    });
                                    d.hide();
                                    return;
                                }

                                let doctype = this.doctype;
                                if (column.includes(",")) {
                                    [column, doctype] = column.split(",");
                                }

                                let index = datatabe_col.colIndex;
                                if (insert_before) {
                                    index = index - 1;
                                }

                                this.add_column_to_datatable(column, doctype, index);
                                d.hide();
                            },
                        });

                        d.show();
                    },
                },
            ],
        });
    }
}
