app_name = "face_checkin"
app_title = "Face Checkin"
app_publisher = "Pupa"
app_description = "Check-in with selfie and geolocation for Frappe HR"
app_email = "development@pupahomecare.com"
app_license = "mit"

doctype_js = {
    "Employee Checkin": "public/js/employee_checkin.js"
}
doctype_list_js = {
    "Employee Checkin": "public/js/employee_checkin_list.js"
}
after_install = "face_checkin.install.after_install"
after_migrate = "face_checkin.install.after_migrate"
doc_events = {
    "Employee Checkin": {
        "validate": "face_checkin.verify.validate_checkin_face",
    }
}
