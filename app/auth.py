from flask import Blueprint, render_template, request, redirect, url_for, session
from werkzeug.security import generate_password_hash, check_password_hash
from flask_login import login_user, logout_user
from zoneinfo import ZoneInfoNotFoundError
from urllib.parse import urljoin, urlparse
from  .models import User
from . import db
from .time_utils import get_timezone

auth = Blueprint("auth", __name__)


def clear_pending_timezone_choice():
    """Remove the temporary login state used by the time-zone choice screen."""
    session.pop("pending_login_user_id", None)
    session.pop("pending_browser_timezone", None)
    session.pop("pending_login_next_page", None)


def safe_next_page(next_page):
    """Return a same-site login redirect target, or ``None`` when unsafe."""
    if not next_page:
        return None

    current_url = urlparse(request.host_url)
    target_url = urlparse(urljoin(request.host_url, next_page))
    if target_url.scheme in {"http", "https"} and target_url.netloc == current_url.netloc:
        return next_page

    return None


def finish_login(user, next_page=None):
    """Log a verified user in and return the normal post-login redirect."""
    login_user(user)
    session["user_id"] = user.id
    session["user_name"] = user.name
    if next_page:
        return redirect(next_page)

    return redirect(url_for("main.home"))


@auth.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        name = (request.form.get("name") or "").strip()
        email = (request.form.get("email") or "").strip()
        # Passwords are intentionally not stripped: spaces can be part of a
        # user's chosen password and should be checked exactly as submitted.
        password = request.form.get("password") or ""
        confirm_password = request.form.get("confirm_password") or ""

        timezone = (request.form.get("timezone") or "").strip()

        errors = []

        # ===== Validations =====
        # 1. Required fields
        if not name:
            errors.append("Name is required.")

        if not email:
            errors.append("Email is required.")
        elif "@" not in email or "." not in email:
            errors.append("Invalid email address.")

        if not password:
            errors.append("Password is required.")
        elif len(password) < 8:
            errors.append("Password must be at least 8 characters long.")

        if not confirm_password:
            errors.append("Please confirm your password.")
        elif password != confirm_password:
            errors.append("Passwords do not match.")

        if not timezone:
            errors.append("Unable to detect time zone.")
        else:
            try:
                get_timezone(timezone)
            except (ZoneInfoNotFoundError, ValueError):
                errors.append("Invalid timezone.")

        # Query only after basic email validation succeeds.
        if email and "@" in email and "." in email:
            existing_user = User.query.filter_by(email=email).first()
            if existing_user:
                errors.append("Email is already registered.")

        # ===== Handle errors =====
        if errors:
            return render_template(
                "register.html",
                errors=errors,
                name=name,
                email=email,
                timezone=timezone,
            )


        # If everything is valid
        # hash password
        password_hash = generate_password_hash(password)
        
        # create user
        new_user = User(name=name, email=email, password_hash=password_hash , timezone=timezone)

        # save user to database
        db.session.add(new_user)
        db.session.commit()

        return redirect("/login")
    
    return render_template("register.html")


@auth.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        email = (request.form.get("email") or "").strip()
        password = request.form.get("password") or ""
        browser_timezone = (request.form.get("timezone") or "").strip()

        errors = []

        # ===== Validations =====
        # 1. Required fields
        if not email:
            errors.append("Email is required.")
        elif "@" not in email or "." not in email:
            errors.append("Invalid email address.")

        if not password:
            errors.append("Password is required.")

        # ===== Handle errors =====
        if errors:
            return render_template("login.html", errors=errors, email=email)
        
        # ====== Authenticate User =====
        existing_user = User.query.filter_by(email=email).first()
        if not existing_user or not check_password_hash(existing_user.password_hash, password):
            errors.append("Invalid email or password.")

        if errors:
            return render_template("login.html", errors=errors, email=email)

        if browser_timezone:
            try:
                get_timezone(browser_timezone)
            except (ZoneInfoNotFoundError, ValueError):
                errors.append("Invalid timezone.")

        if errors:
            return render_template("login.html", errors=errors, email=email)

        next_page = safe_next_page(request.args.get("next"))

        if browser_timezone and existing_user.timezone != browser_timezone:
            session["pending_login_user_id"] = existing_user.id
            session["pending_browser_timezone"] = browser_timezone
            session["pending_login_next_page"] = next_page
            return render_template(
                "timezone_change.html",
                saved_timezone=existing_user.timezone,
                browser_timezone=browser_timezone,
            )

        clear_pending_timezone_choice()
        return finish_login(existing_user, next_page)

    clear_pending_timezone_choice()
    return render_template("login.html")


@auth.route("/login/timezone-choice", methods=["POST"])
def confirm_timezone_choice():
    user_id = session.get("pending_login_user_id")
    browser_timezone = session.get("pending_browser_timezone")
    next_page = session.get("pending_login_next_page")
    choice = request.form.get("timezone_choice")

    if not user_id or not browser_timezone or choice not in {"keep", "update"}:
        clear_pending_timezone_choice()
        return redirect(url_for("auth.login"))

    try:
        get_timezone(browser_timezone)
    except (ZoneInfoNotFoundError, ValueError):
        clear_pending_timezone_choice()
        return redirect(url_for("auth.login"))

    user = db.session.get(User, user_id)
    if not user:
        clear_pending_timezone_choice()
        return redirect(url_for("auth.login"))

    if choice == "update":
        user.timezone = browser_timezone
        db.session.commit()

    clear_pending_timezone_choice()
    return finish_login(user, next_page)


@auth.route('/logout')
def logout():
    # Remove our custom session keys and log the user out
    session.pop('user_id', None)
    session.pop('user_name', None)
    clear_pending_timezone_choice()
    logout_user()
    return redirect(url_for('main.login'))
