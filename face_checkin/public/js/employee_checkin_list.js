const NEXT_IN = { log_type: "IN", label: __("Check In"), working_label: __("Checking In..."), icon: "circle-arrow-right" };
const NEXT_OUT = { log_type: "OUT", label: __("Check Out"), working_label: __("Checking Out..."), icon: "circle-arrow-left" };

const base_settings = frappe.listview_settings["Employee Checkin"] || {};
const base_onload = base_settings.onload;

frappe.listview_settings["Employee Checkin"] = Object.assign(base_settings, {
	onload(listview) {
		if (base_onload) base_onload.call(this, listview);
		patch_checkin_button(listview);
	},
	primary_action() {
		const listview = cur_list;
		if (!listview?.checkin_employee) return frappe.new_doc("Employee Checkin");
		open_selfie_checkin(listview, listview.next_checkin || NEXT_IN);
	},
});

// HRMS sets up the employee and button asynchronously, so wait until it is ready, then replace the button action
function patch_checkin_button(listview, tries = 0) {
	if (listview.checkin_employee && listview.set_primary_action && !listview._selfie_patched) {
		listview._selfie_patched = true;
		listview.set_primary_action = function () {
			const next = listview.next_checkin;
			if (!next) return;
			listview.page.set_primary_action(
				next.label,
				() => open_selfie_checkin(listview, next),
				next.icon,
				next.working_label
			);
		};
		listview.set_primary_action();
		return;
	}
	if (tries < 50) setTimeout(() => patch_checkin_button(listview, tries + 1), 200);
}

function get_coords() {
	return new Promise((resolve, reject) => {
		if (!navigator.geolocation) return reject(new Error("no geolocation"));
		navigator.geolocation.getCurrentPosition(
			(pos) =>
				resolve({
					latitude: pos.coords.latitude,
					longitude: pos.coords.longitude,
					accuracy: pos.coords.accuracy,
				}),
			reject,
			{ enableHighAccuracy: true, timeout: 15000 }
		);
	});
}

async function open_selfie_checkin(listview, next) {
	let coords;
	try {
		coords = await get_coords();
	} catch (e) {
		frappe.msgprint(__("Location access is needed to check in. Please allow location in your browser."));
		return;
	}

	const time = frappe.datetime.now_datetime();
	const employee_name = listview.checkin_employee?.employee_name || "";
	let selfie = null;
	let stream = null;

	const dialog = new frappe.ui.Dialog({
		title: next.label,
		fields: [
			{ fieldname: "time", label: __("Time"), fieldtype: "Datetime", read_only: 1, default: time },
			{ fieldname: "employee_name", label: __("Employee Name"), fieldtype: "Data", read_only: 1, default: employee_name },
			{ fieldtype: "Section Break", hide_border: 1 },
			{ fieldname: "latitude", label: __("Latitude"), fieldtype: "Float", precision: "7", read_only: 1, default: coords.latitude },
			{ fieldtype: "Column Break" },
			{ fieldname: "longitude", label: __("Longitude"), fieldtype: "Float", precision: "7", read_only: 1, default: coords.longitude },
			{ fieldtype: "Section Break", label: __("Selfie") },
			{
				fieldname: "selfie_area",
				fieldtype: "HTML",
				options: `
					<div>
						<video class="selfie-video" autoplay playsinline muted
							style="width:100%;border-radius:8px;background:#000"></video>
						<img class="selfie-preview" style="display:none;width:100%;border-radius:8px">
						<div class="text-center" style="margin-top:8px">
							<button type="button" class="btn btn-default btn-sm take-selfie">${__("Take selfie")}</button>
						</div>
					</div>`,
			},
		],
		primary_action_label: __("Confirm {0}", [next.label]),
		primary_action: async () => {
			if (!selfie) return;
			const $confirm = dialog.$wrapper.find(".modal-footer .btn-primary");
			$confirm.prop("disabled", true);
			try {
				const photo_url = await upload_selfie(selfie);
				await frappe.db.insert({
					doctype: "Employee Checkin",
					employee: listview.checkin_employee.name,
					log_type: next.log_type,
					time: time,
					latitude: coords.latitude,
					longitude: coords.longitude,
					fc_latitude: coords.latitude,
					fc_longitude: coords.longitude,
					fc_accuracy: coords.accuracy,
					fc_photo: photo_url,
					geolocation: JSON.stringify({
						type: "FeatureCollection",
						features: [
							{
								type: "Feature",
								properties: {},
								geometry: { type: "Point", coordinates: [coords.longitude, coords.latitude] },
							},
						],
					}),
				});
				dialog.hide();
				frappe.show_alert({ message: __("{0} successful", [next.label]), indicator: "green" });
				listview.next_checkin = next.log_type === "IN" ? NEXT_OUT : NEXT_IN;
				listview.set_primary_action();
				listview.refresh();
			} catch (e) {
				$confirm.prop("disabled", false);
			}
		},
	});

	dialog.show();
	dialog.onhide = () => stop_camera();

	const $area = dialog.fields_dict.selfie_area.$wrapper;
	const video = $area.find(".selfie-video")[0];
	const preview = $area.find(".selfie-preview")[0];
	const $take = $area.find(".take-selfie");
	const $confirm = dialog.$wrapper.find(".modal-footer .btn-primary");
	$confirm.prop("disabled", true);

	function stop_camera() {
		if (stream) stream.getTracks().forEach((t) => t.stop());
		stream = null;
	}

	try {
		stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
		video.srcObject = stream;
	} catch (e) {
		frappe.msgprint(__("Camera access is needed for the selfie. Please allow camera in your browser."));
	}

	$take.on("click", async () => {
		// Retake: clear the photo and show the live camera again
		if (selfie) {
			selfie = null;
			preview.style.display = "none";
			video.style.display = "block";
			$take.text(__("Take selfie"));
			$confirm.prop("disabled", true);
			return;
		}
		if (!video.videoWidth) return;

		const canvas = document.createElement("canvas");
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		canvas.getContext("2d").drawImage(video, 0, 0);
		selfie = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));

		preview.src = URL.createObjectURL(selfie);
		preview.style.display = "block";
		video.style.display = "none";
		$take.text(__("Retake selfie"));
		$confirm.prop("disabled", false);
	});
}

async function upload_selfie(blob) {
	const form = new FormData();
	form.append("file", blob, `selfie_${Date.now()}.jpg`);
	form.append("is_private", 1);
	const res = await fetch("/api/method/upload_file", {
		method: "POST",
		headers: { "X-Frappe-CSRF-Token": frappe.csrf_token },
		body: form,
	});
	const data = await res.json();
	return data.message.file_url;
}
