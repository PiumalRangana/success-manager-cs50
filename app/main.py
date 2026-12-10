from flask import Blueprint, render_template, redirect, url_for, request, session, flash, jsonify
from flask_login import login_required, current_user
from app.helpers import task_text_color
from  .models import Task, TimeSession
from .ai_insight_provider import (
    AIInsightLimitError,
    AIInsightProviderError,
    AIInsightRequestError,
    get_saved_ai_insight_status,
    generate_ai_insights
)
from . import db
from datetime import datetime, timedelta, time
from sqlalchemy import or_
import re

from app.time_utils import (
    local_day_bounds_to_utc,
    serialize_utc_for_api,
    utc_now_for_db,
    utc_to_local,
)
main = Blueprint('main', __name__)

TASK_TEXT_MAX_LENGTH = 256
TASK_COLOR_PATTERN = re.compile(r"^#[0-9A-Fa-f]{6}$")


def validate_task_form(task_text, task_color):
    """Return cleaned task text and user-facing validation errors."""

    # Browser constraints improve the form experience, but requests can bypass
    # them, so the server protects the database and colour helper as well.
    cleaned_task_text = (task_text or "").strip()
    errors = []

    if not cleaned_task_text:
        errors.append("Task name cannot be blank.")
    elif len(cleaned_task_text) > TASK_TEXT_MAX_LENGTH:
        errors.append(f"Task name must be {TASK_TEXT_MAX_LENGTH} characters or fewer.")

    if not TASK_COLOR_PATTERN.fullmatch(task_color or ""):
        errors.append("Choose a valid task color.")

    return cleaned_task_text, errors


@main.route('/')
def land():
    return render_template('landing.html')

@main.route("/about")
def about():
    return render_template("about.html")

@main.route("/login")
def login():
    return render_template("login.html")

#add task route

@main.route('/add_task',methods=["GET", "POST"])
@login_required
def add_task():
    if request.method == "POST":
        task_text, errors = validate_task_form(
            request.form.get("task_txt"),
            request.form.get("tsk_color")
        )
        is_daily = request.form.get("is_daily") == "on"
        task_color = request.form.get("tsk_color")

        if errors:
            return render_template(
                "add_tasks.html",
                errors=errors,
                task_text=task_text,
                is_daily=is_daily,
                task_color=task_color
            ), 400
        
        # Save to data base
        new_task = Task(user_id = session["user_id"], task_text = task_text, 
                        is_daily = is_daily, color = task_color)

        db.session.add(new_task)
        db.session.commit()
        return redirect(url_for('main.home'))

    return render_template("add_tasks.html")

@main.route('/home',methods=["GET"])
@login_required
def home():

    user = {'user_id': current_user.id, 'user_name': current_user.name}

    # get tasks from database
    tasks = Task.query.filter_by(user_id=current_user.id, is_complete=0, is_deleted=0).all()

    # check the data base for running timers.
    running_timer = TimeSession.query.filter_by(user_id=current_user.id, status='running', end_time=None).first()

    #if running timers
    if running_timer:
        # render home page with running session's id and start time
        return render_template('index.html', user=user, tasks=tasks, running_timer_id=running_timer.id, 
                               started_time=serialize_utc_for_api(running_timer.start_time))
    

    # If no timers running
    return render_template('index.html', user=user, tasks=tasks)

# Delete task route
@main.route('/delete_task/<int:task_id>',methods=["POST"] )
@login_required
def delete_task(task_id):
    task = db.session.get(Task, task_id)

    if not task or task.is_deleted:
        flash("Task no longer exists.", "info")
        return redirect(url_for('main.home'))

    if task.user_id != current_user.id:
        flash("You're not authorized to delete this task.", "danger")
        return redirect(url_for('main.home'))

    #check for timer sessions
    timer_sessions_for_task = TimeSession.query.filter_by(user_id=current_user.id, task_id=task.id).first()
    #if timer sessions exisists
    if timer_sessions_for_task:
        #soft delete
        task.is_deleted = True
        db.session.commit()
        return redirect(url_for('main.home'))

    # if no timer sessions hard telete
    db.session.delete(task)
    db.session.commit()
    return redirect(url_for('main.home'))

# edit task route
@main.route('/edit_task/<int:task_id>', methods=["GET","POST"])
@login_required
def edit_task(task_id):
    task = db.session.get(Task, task_id)

    # Verify ownership before displaying or accepting changes to a task.
    if not task or task.is_deleted:
        flash("Task no longer exists.", "info")
        return redirect(url_for('main.home'))

    if task.user_id != current_user.id:
        flash("You're not authorized to edit this task.", "danger")
        return redirect(url_for('main.home'))

    if request.method == "GET":
        return render_template('edit_task.html', task=task)
    
    task_text, errors = validate_task_form(
        request.form.get("task_txt"),
        request.form.get("tsk_color")
    )
    is_daily = request.form.get("is_daily") == "on"
    task_color = request.form.get("tsk_color")

    if errors:
        return render_template(
            'edit_task.html',
            task=task,
            errors=errors,
            task_text=task_text,
            is_daily=is_daily,
            task_color=task_color
        ), 400

    # Update fields
    task.task_text = task_text
    task.is_daily = is_daily
    task.color = task_color

    db.session.commit()
    flash("Task updated successfully.", "success")

    return redirect(url_for('main.home'))

# mark complete route
@main.route('/complete_task/<int:task_id>', methods=["POST"])
@login_required
def complete_task(task_id):
    task = db.session.get(Task, task_id)

    if not task or task.is_deleted:
        flash("Task no longer exists.", "info")
        return redirect(url_for('main.home'))

    if task.user_id != current_user.id:
        flash("You're not authorized to change this task.", "danger")
        return redirect(url_for('main.home'))

    if task.is_complete:
        flash("This task is already completed.", "info")
        return redirect(url_for('main.completed_tasks'))
    
    task.is_complete = True
    db.session.commit()

        
    return redirect(url_for('main.home'))

# Completed tasks get
@main.route('/completed_tasks', methods=["GET"])
@login_required
def completed_tasks():
    completed_tasks = Task.query.filter_by(
        user_id=current_user.id,
        is_complete=True,
        is_deleted=False
    ).all()
    return render_template("completed_tasks.html", completed_tasks = completed_tasks)

# Completed tasks post
@main.route('/completed_tasks_undo/<int:task_id>', methods=["POST"])
@login_required
def completed_tasks_undo(task_id):
    task = db.session.get(Task, task_id)

    # A submitted URL can be stale or belong to another account, so do not
    # assume the task exists merely because it appeared in a previous page load.
    if not task or task.is_deleted:
        flash("Task no longer exists.", "info")
        return redirect(url_for('main.completed_tasks'))

    if task.user_id != current_user.id:
        flash("You're not authorized to change this task.", "danger")
        return redirect(url_for('main.completed_tasks'))

    if not task.is_complete:
        flash("This task is already active.", "info")
        return redirect(url_for('main.home'))

    task.is_complete = False
    db.session.commit()
    flash("Task moved back to your active tasks.", "success")
    return redirect(url_for('main.home'))

# start timer
@main.route('/timer/start', methods=['POST'])
@login_required
def start_timer():

    # Check if there's already a running timer for the user
    running_timer = TimeSession.query.filter_by(user_id=current_user.id, status='running', end_time=None).first()
    if running_timer:
        return jsonify({"error": "A timer is already running"}), 400

    data = request.json
    task_id = data['task_id']

    start_time = utc_now_for_db()

    # save to DB
    new_time_session = TimeSession(
        task_id = task_id,
        user_id = session["user_id"],
        start_time = start_time
    )

    db.session.add(new_time_session)
    db.session.commit()

    return jsonify({
        'start_time': serialize_utc_for_api(start_time)
    }), 200

# stop timer
@main.route('/timer/stop', methods=['POST'])
@login_required
def stop_timer():

    # get the running time session
    time_session = TimeSession.query.filter_by(user_id=current_user.id, status='running').first()

    if not time_session:
        return jsonify({"error": "No running timer found"}), 400


    stop_time = utc_now_for_db()
    current_task_id = time_session.task_id

    # Stop timer in db
    time_session.end_time = stop_time
    time_session.status = "stopped"
    db.session.commit()

    # get all time session data from data base
    task_time_sessions = TimeSession.query.filter_by(task_id=current_task_id, user_id=current_user.id, status='stopped')

    # calculate all the time spent in that task
    duration = timedelta(0)
    for session in task_time_sessions:
        duration += (session.end_time - session.start_time)
    
    duration_seconds = int(duration.total_seconds())

    # send it.
    return jsonify({
        'message': "timer stopped",
        'duration': duration_seconds
    }), 200

# -------------------------------------------------------------------
# API: Get chart sessions for the user's local day
# -------------------------------------------------------------------
# Returns sessions that began today plus earlier sessions that are still relevant today.
# Including those sessions lets an overnight or still-running timer be drawn from midnight.
# Used by the D3 donut chart to render daily activity.
# -------------------------------------------------------------------
@main.route('/api/sessions/daily')
@login_required
def get_time_ring_data():
    now_utc = utc_now_for_db()
    user_local_date = utc_to_local(now_utc, current_user.timezone).date()
    day_start, day_end = local_day_bounds_to_utc(
        user_local_date,
        current_user.timezone,
    )

    # The second condition keeps overnight or still-running sessions in today's ring.
    sessions = TimeSession.query.filter(
        TimeSession.user_id == current_user.id,
        TimeSession.start_time < day_end,
        or_(
            TimeSession.end_time.is_(None),
            TimeSession.end_time > day_start,
        ),
    ).order_by(TimeSession.start_time).all()

    return jsonify({
        "timezone": current_user.timezone,
        "day_start": serialize_utc_for_api(day_start),
        "day_end": serialize_utc_for_api(day_end),
        "sessions": [
            {
                "start_time": serialize_utc_for_api(session.start_time),
                "end_time": (
                    serialize_utc_for_api(session.end_time)
                    if session.end_time else None
                ),
                "color": session.task.color,
                "name": session.task.task_text,
            }
            for session in sessions
        ],
    })


@main.route('/analytics')
@login_required
def get_analytics_page():
    user_today = utc_to_local(
        utc_now_for_db(),
        current_user.timezone,
    ).date().isoformat()
    return render_template(
        "analytics.html",
        analytics_timezone=current_user.timezone,
        analytics_today=user_today,
    )

@main.route('/api/analytics/sessions')
@login_required
def get_sessions_for_date_range():
    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")

    if not start_date or not end_date:
        return jsonify({"error": "start_date and end_date are required"}), 400

    try:
        start_date_obj = datetime.strptime(start_date, "%Y-%m-%d").date()
        end_date_obj = datetime.strptime(end_date, "%Y-%m-%d").date()
    except ValueError:
        return jsonify({"error": "Dates must use YYYY-MM-DD format"}), 400

    if start_date_obj > end_date_obj:
        return jsonify({"error": "start_date must be before or equal to end_date"}), 400

    range_start, _ = local_day_bounds_to_utc(
        start_date_obj,
        current_user.timezone,
    )
    _, range_end = local_day_bounds_to_utc(
        end_date_obj,
        current_user.timezone,
    )

    # Fetch every session that overlaps the user-local date range. Return the
    # exact UTC bounds so browser calculations can clip sessions consistently.
    sessions = TimeSession.query.filter(
        TimeSession.user_id == current_user.id,
        TimeSession.start_time < range_end,
        or_(TimeSession.end_time.is_(None), TimeSession.end_time > range_start),
    ).order_by(TimeSession.start_time).all()

    return jsonify({
        "range_start": serialize_utc_for_api(range_start),
        "range_end": serialize_utc_for_api(range_end),
        "sessions": [
            {
                "id": s.id,
                "task_id": s.task_id,
                "start_time": serialize_utc_for_api(s.start_time),
                "end_time": serialize_utc_for_api(s.end_time) if s.end_time else None,
                "color": s.task.color,
                "name": s.task.task_text
            }
            for s in sessions
        ]
    })


@main.route('/api/ai-insight', methods=["POST"])
@login_required
def get_ai_insight():
    try:
        insight_response = generate_ai_insights(
            current_user.id,
            request.get_json(silent=True),
            allow_cached_result=request.args.get('new') != 'true'
        )
    except AIInsightRequestError as error:
        return jsonify({'error': str(error)}), 400
    except AIInsightLimitError as error:
        return jsonify({'error': str(error)}), 429
    except AIInsightProviderError as error:
        return jsonify({'error': str(error)}), 503

    return jsonify(insight_response)


@main.route('/api/ai-insight/status', methods=["POST"])
@login_required
def get_saved_ai_insight():
    """Check for a saved insight without generating a new AI response."""

    try:
        status = get_saved_ai_insight_status(
            current_user.id,
            request.get_json(silent=True)
        )
    except AIInsightRequestError as error:
        return jsonify({'error': str(error)}), 400
    except AIInsightProviderError as error:
        return jsonify({'error': str(error)}), 503

    return jsonify(status)
