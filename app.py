"""Entry point for AirFlow Diagrammer (Python + Streamlit + OpenCV + MediaPipe)."""

from __future__ import annotations

import atexit

import streamlit as st

from components.dashboard import render_dashboard
from components.toolbar import load_sample_graph
from config import APP_NAME
from graph.graph_store import GraphStore
from vision.calibration import load_settings


def _cleanup_camera() -> None:
    cam = st.session_state.get("webcam_instance") if hasattr(st, "session_state") else None
    if cam is not None:
        try:
            cam.release()
        except Exception:  # noqa: BLE001
            pass


def _init_session_state() -> GraphStore:
    if "settings" not in st.session_state:
        st.session_state["settings"] = load_settings()
    if "editor_mode" not in st.session_state:
        st.session_state["editor_mode"] = "MOVE"
    if "default_shape" not in st.session_state:
        st.session_state["default_shape"] = "rect"
    if "show_settings" not in st.session_state:
        st.session_state["show_settings"] = False
    if "show_export" not in st.session_state:
        st.session_state["show_export"] = True
    if "calibration_mode" not in st.session_state:
        st.session_state["calibration_mode"] = False
    if "camera_running" not in st.session_state:
        st.session_state["camera_running"] = False

    if "graph_store" not in st.session_state:
        loaded = GraphStore.load_from_disk()
        if loaded is None:
            sample, _ = load_sample_graph("login_auth_flow.json")
            loaded = GraphStore(initial_graph=sample)
        st.session_state["graph_store"] = loaded
    return st.session_state["graph_store"]


def main() -> None:
    st.set_page_config(
        page_title=APP_NAME,
        page_icon="🔷",
        layout="wide",
        initial_sidebar_state="collapsed",
    )
    atexit.register(_cleanup_camera)
    store = _init_session_state()
    render_dashboard(store)


if __name__ == "__main__":
    main()
